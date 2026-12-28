use std::{collections::HashMap, time::Duration};

use bollard::Docker;
use futures_util::{SinkExt, StreamExt};
use sysinfo::System;
use tokio::{sync::mpsc, task::JoinHandle, time::interval};
use tokio_tungstenite::{
    connect_async,
    tungstenite::{Message, client::IntoClientRequest},
};

use crate::{
    Result, containers,
    folium::Folium,
    protocol::{ProtocolDesired, Report},
};

fn get_load(system: &mut System) -> Report {
    system.refresh_memory();
    let free_percent = system.available_memory() * 100 / system.total_memory().max(1);
    Report::Load {
        free_percent: free_percent as i64,
    }
}

pub async fn run(folium: &Folium) -> Result<()> {
    let address = folium.url.replacen("http", "ws", 1) + "/api/daemon/socket";
    let mut request = address.into_client_request()?;
    let authorization = format!("Bearer {}", folium.credential).parse()?;
    request.headers_mut().insert("authorization", authorization);

    let (socket, _) = connect_async(request).await?;
    let (mut writer, mut reader) = socket.split();
    let docker = Docker::connect_with_local_defaults()?;
    let (reports, mut outbox) = mpsc::unbounded_channel();
    let mut tasks: HashMap<String, JoinHandle<()>> = HashMap::new();
    let mut system = System::new().map_err(|error| error.to_string())?;
    let mut load = interval(Duration::from_secs(10));

    let result = loop {
        tokio::select! {
            _ = load.tick() => {
                let message = serde_json::to_string(&get_load(&mut system))?;
                if let Err(error) = writer.send(Message::text(message)).await {
                    break Err(error.into());
                }
            }
            Some(report) = outbox.recv() => {
                let message = serde_json::to_string(&report)?;
                if let Err(error) = writer.send(Message::text(message)).await {
                    break Err(error.into());
                }
            }
            message = reader.next() => match message {
                Some(Ok(Message::Text(text))) => {
                    let desired: ProtocolDesired = serde_json::from_str(&text)?;
                    tasks.retain(|id, task| {
                        let is_wanted = desired.workloads.iter().any(|workload| workload.deployment_id == *id);
                        if !is_wanted {
                            task.abort();
                        }
                        is_wanted
                    });
                    containers::remove_unwanted(&docker, &desired.workloads).await?;
                    for workload in desired.workloads {
                        tasks.entry(workload.deployment_id.clone()).or_insert_with(|| {
                            tokio::spawn(containers::deploy(docker.clone(), folium.clone(), workload, reports.clone()))
                        });
                    }
                }
                Some(Ok(_)) => {}
                Some(Err(error)) => break Err(error.into()),
                None => break Err("Folium closed the connection".into()),
            }
        }
    };
    for task in tasks.values() {
        task.abort();
    }
    result
}
