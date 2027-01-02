use std::{collections::HashMap, sync::Arc, time::Duration};

use bollard::Docker;
use futures_util::{SinkExt, StreamExt, future::join_all};
use sysinfo::System;
use tokio::{
    net::TcpStream,
    sync::{
        Mutex,
        mpsc::{self, UnboundedSender},
        watch,
    },
    task::{AbortHandle, JoinSet, spawn_blocking},
    time::{Instant, interval, timeout},
};
use tokio_tungstenite::{
    MaybeTlsStream, WebSocketStream, connect_async,
    tungstenite::{Message, client::IntoClientRequest},
};

use crate::{
    Result, app_logs, containers,
    folium::Folium,
    image_files, mesh,
    protocol::{ProtocolDesired, Relay, Report},
    proxy::Proxy,
    queries,
};

fn get_load(system: &mut System) -> Report {
    system.refresh_memory();
    let free_percent = system.available_memory() * 100 / system.total_memory().max(1);
    Report::Load {
        free_percent: free_percent as i64,
    }
}

pub fn get_public_address() -> Option<String> {
    let mut response = ureq::get("https://1.1.1.1/cdn-cgi/trace").call().ok()?;
    let trace = response.body_mut().read_to_string().ok()?;
    let address = trace.lines().find_map(|line| line.strip_prefix("ip="));
    address.map(String::from)
}

fn replace_changed<T: PartialEq>(sender: &watch::Sender<T>, next: T) {
    sender.send_if_modified(|current| {
        let has_changed = *current != next;
        *current = next;
        has_changed
    });
}

async fn measure(address: &str) -> Option<Duration> {
    let mut fastest = None;
    for _ in 0..3 {
        let started = Instant::now();
        let connecting = TcpStream::connect((address, 443));
        if let Ok(Ok(_)) = timeout(Duration::from_secs(5), connecting).await {
            let took = started.elapsed();
            fastest = Some(fastest.map_or(took, |earlier: Duration| earlier.min(took)));
        }
    }
    fastest
}

async fn report_closest_relay(
    desired: watch::Receiver<ProtocolDesired>,
    reports: UnboundedSender<Report>,
) {
    let mut every = interval(Duration::from_secs(600));
    let mut reported = None;
    loop {
        every.tick().await;
        let relay = desired.borrow().relay.clone();
        let Some(Relay { addresses, .. }) = relay else {
            continue;
        };
        let measured = join_all(addresses.iter().map(|address| measure(address))).await;
        let reached = measured.into_iter().zip(addresses);
        let closest = reached
            .filter_map(|(took, address)| Some((took?, address)))
            .min();
        let closest = closest.map(|(_, address)| address);
        if closest.is_none() || closest == reported {
            continue;
        }
        if let Some(address) = closest.clone() {
            let _ = reports.send(Report::ClosestRelay { address });
        }
        reported = closest;
    }
}

async fn report_address(reports: UnboundedSender<Report>) {
    let mut every = interval(Duration::from_secs(600));
    loop {
        every.tick().await;
        if let Ok(Some(address)) = spawn_blocking(get_public_address).await {
            let _ = reports.send(Report::Address { address });
        }
    }
}

async fn report_latest(
    mut latest: watch::Receiver<Option<Report>>,
    reports: UnboundedSender<Report>,
) {
    loop {
        let report = latest.borrow_and_update().clone();
        if let Some(report) = report {
            let _ = reports.send(report);
        }
        if latest.changed().await.is_err() {
            return;
        }
    }
}

pub async fn connect(
    url: &str,
    credential: &str,
    path: &str,
) -> Result<WebSocketStream<MaybeTlsStream<TcpStream>>> {
    let address = url.replacen("http", "ws", 1) + path;
    let mut request = address.into_client_request()?;
    let authorization = format!("Bearer {credential}").parse()?;
    let version = concat!("foliumd/", env!("CARGO_PKG_VERSION")).parse()?;
    request.headers_mut().insert("authorization", authorization);
    request.headers_mut().insert("user-agent", version);
    let (socket, _) = connect_async(request).await?;
    Ok(socket)
}

pub async fn run(
    folium: &Folium,
    mesh_reports: &[watch::Receiver<Option<Report>>],
    saved: &watch::Sender<Option<ProtocolDesired>>,
    proxy: &Arc<Mutex<Proxy>>,
) -> Result<()> {
    let socket = connect(&folium.url, &folium.credential, "/api/daemon/socket").await?;
    let (mut writer, mut reader) = socket.split();
    let docker = Docker::connect_with_local_defaults()?;
    if let Err(error) = image_files::remove_leftovers(&docker).await {
        eprintln!("Couldn’t remove the containers used to read images: {error}");
    }
    let (reports, mut outbox) = mpsc::unbounded_channel();
    let mut latest: Option<watch::Sender<ProtocolDesired>> = None;
    let mut tasks = JoinSet::new();
    let mut deploys: HashMap<String, AbortHandle> = HashMap::new();
    let mut followed: HashMap<String, AbortHandle> = HashMap::new();
    let mut asked: HashMap<String, AbortHandle> = HashMap::new();
    let mut system = System::new().map_err(|error| error.to_string())?;
    tasks.spawn(report_address(reports.clone()));
    for latest in mesh_reports {
        tasks.spawn(report_latest(latest.clone(), reports.clone()));
    }
    let mut load = interval(Duration::from_secs(10));

    loop {
        tokio::select! {
            _ = load.tick() => {
                reports.send(get_load(&mut system))?;
            }
            Some(_) = tasks.join_next() => {}
            Some(report) = outbox.recv() => {
                let message = serde_json::to_string(&report)?;
                writer.send(Message::text(message)).await?;
            }
            message = reader.next() => match message {
                Some(Ok(Message::Text(text))) => {
                    let mut desired: ProtocolDesired = serde_json::from_str(&text)?;
                    let queries = desired.queries.take().unwrap_or_default();
                    asked.retain(|id, asking| {
                        let is_wanted = queries.iter().any(|query| query.id == *id);
                        if !is_wanted {
                            asking.abort();
                        }
                        is_wanted
                    });
                    for query in queries {
                        asked.entry(query.id.clone()).or_insert_with(|| {
                            let mut workloads = desired.workloads.iter();
                            let workload = workloads.find(|workload| workload.deployment_id == query.deployment_id);
                            tasks.spawn(queries::run(docker.clone(), query, workload.cloned(), reports.clone()))
                        });
                    }
                    deploys.retain(|id, deploy| {
                        let is_wanted = desired.workloads.iter().any(|workload| workload.deployment_id == *id);
                        if !is_wanted {
                            deploy.abort();
                        }
                        is_wanted
                    });
                    replace_changed(saved, Some(desired.clone()));
                    if let Some(latest) = &latest {
                        replace_changed(latest, desired.clone());
                    } else {
                        let (sender, receiver) = watch::channel(desired.clone());
                        tasks.spawn(report_closest_relay(receiver.clone(), reports.clone()));
                        tasks.spawn(containers::keep_restored(docker.clone(), folium.clone(), receiver.clone()));
                        tasks.spawn(containers::keep_applied(docker.clone(), proxy.clone(), receiver, reports.clone()));
                        latest = Some(sender);
                    }
                    let watched = desired.watched_logs.unwrap_or_default();
                    followed.retain(|id, follower| {
                        let is_watched = watched.contains(id);
                        if !is_watched {
                            follower.abort();
                        }
                        is_watched
                    });
                    for workload in desired.workloads {
                        if workload.is_live {
                            if watched.contains(&workload.deployment_id) {
                                followed.entry(workload.deployment_id.clone()).or_insert_with(|| {
                                    tasks.spawn(app_logs::follow(docker.clone(), workload.clone(), reports.clone()))
                                });
                            }
                            continue;
                        }
                        deploys.entry(workload.deployment_id.clone()).or_insert_with(|| {
                            let network = mesh::find_network(&desired.mesh, &workload).cloned();
                            tasks.spawn(containers::deploy(docker.clone(), folium.clone(), workload, network, reports.clone()))
                        });
                    }
                }
                Some(Ok(_)) => {}
                Some(Err(error)) => return Err(error.into()),
                None => return Err("Folium closed the connection".into()),
            }
        }
    }
}
