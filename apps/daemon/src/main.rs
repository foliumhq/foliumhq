mod client;
mod docker;

use anyhow::Result;
use bollard::Docker;
use client::{
    Client, Reports,
    desired::Deployment,
    observed::{Report, ReportActive, ReportStatus},
};
use std::{
    collections::{HashMap, HashSet},
    env,
    path::{Path, PathBuf},
    time::Duration,
};
use tokio::{fs, sync::watch, task::JoinSet, time::sleep};

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<()> {
    let client = Client::new(&env::var("FOLIUM_URL")?, env::var("FOLIUM_DAEMON_TOKEN")?)?;
    let directory = PathBuf::from(env::var("FOLIUM_STATE")?);
    fs::create_dir_all(&directory).await?;
    let lock = std::fs::File::create(directory.join("daemon.lock"))?;
    lock.try_lock()?;
    let docker = Docker::connect_with_socket_defaults()?;
    let services = directory.join("services");
    fs::create_dir_all(&services).await?;
    migrate(&directory, &services).await?;
    let mut entries = fs::read_dir(&services).await?;
    let mut workers = JoinSet::new();
    let mut targets = HashMap::new();
    let (reports, status) = watch::channel(Reports::new());
    while let Some(entry) = entries.next_entry().await? {
        let path = entry.path();
        if path.extension().is_some_and(|ext| ext == "json") {
            let live: Deployment = serde_json::from_slice(&fs::read(&path).await?)?;
            anyhow::ensure!(
                path == services.join(format!("{}.json", live.service_id)),
                "Wrong service file"
            );
            let (target, receiver) = watch::channel(Some(live.clone()));
            targets.insert(live.service_id, target);
            workers.spawn(reconcile(
                live.service_id,
                docker.clone(),
                path,
                Some(live),
                receiver,
                reports.clone(),
            ));
        }
    }
    let (desired, mut snapshots) = watch::channel(Vec::new());
    tokio::spawn(client.watch_deployments(desired, status));
    loop {
        tokio::select! {
            result = workers.join_next(), if !workers.is_empty() => {
                if let Some(result) = result { result??; }
            }
            result = snapshots.changed() => {
                result?;
                let snapshot = snapshots.borrow_and_update();
                let assigned: HashSet<_> = snapshot.iter().map(|app| app.service_id).collect();
                targets.retain(|id, target| {
                    if target.is_closed() { return false; }
                    if !assigned.contains(id) {
                        target.send_if_modified(|current| current.take().is_some());
                    }
                    true
                });
                for app in snapshot.iter() {
                    let id = app.service_id;
                    targets.entry(id).or_insert_with(|| {
                        let (target, receiver) = watch::channel(Some(app.clone()));
                        let path = services.join(format!("{id}.json"));
                        workers.spawn(reconcile(id, docker.clone(), path, None, receiver, reports.clone()));
                        target
                    }).send_if_modified(|current| {
                        if current.as_ref().is_some_and(|d| d.revision == app.revision) { return false; }
                        *current = Some(app.clone());
                        true
                    });
                }
            }
        }
    }
}

async fn migrate(directory: &Path, services: &Path) -> Result<()> {
    let legacy = directory.join("live.json");
    if fs::try_exists(&legacy).await? {
        let mut value: serde_json::Value = serde_json::from_slice(&fs::read(&legacy).await?)?;
        value["serviceId"] = "00000000-0000-4000-8000-000000000001".into();
        let deployment: Deployment = serde_json::from_value(value)?;
        let path = services.join(format!("{}.json", deployment.service_id));
        if !fs::try_exists(&path).await? {
            save(&path, &deployment).await?;
        }
        fs::rename(&legacy, directory.join("live.json.bak")).await?;
    }
    Ok(())
}

async fn save(path: &Path, deployment: &Deployment) -> Result<()> {
    let pending = path.with_extension("pending");
    fs::write(&pending, serde_json::to_vec(deployment)?).await?;
    fs::rename(&pending, path).await?;
    Ok(())
}

async fn reconcile(
    id: uuid::Uuid,
    docker: Docker,
    path: PathBuf,
    mut live: Option<Deployment>,
    mut deployments: watch::Receiver<Option<Deployment>>,
    reports: watch::Sender<Reports>,
) -> Result<()> {
    let publish = |report| {
        reports.send_modify(|snapshot| {
            snapshot.insert(id, report);
        })
    };
    let mut active: Option<ReportActive> = None;
    deployments.mark_changed();
    loop {
        let deployment = tokio::select! {
            result = deployments.changed() => {
                result?;
                deployments.borrow_and_update().clone()
            },
            () = monitor(&docker, live.as_ref()) => {
                let Some(app) = &live else { continue };
                Some(app.clone())
            }
        };
        let Some(deployment) = deployment else {
            if let Some(app) = &live {
                if let Err(error) = docker::remove(&docker, app.revision).await {
                    eprintln!("Failed to retire {}: {error}", app.revision);
                    sleep(Duration::from_secs(5)).await;
                    deployments.mark_changed();
                    continue;
                }
                fs::remove_file(&path).await?;
                live = None;
                active = None;
            }
            reports.send_modify(|snapshot| {
                snapshot.remove(&id);
            });
            if deployments.has_changed()? {
                continue;
            }
            return Ok(());
        };
        let revision = deployment.revision;
        let previous = live.as_ref().map(|app| app.revision);
        let replacing = previous != Some(revision);
        if replacing {
            publish(Report {
                revision,
                status: ReportStatus::Starting,
                active: active.clone(),
            });
        }
        let result = docker::deploy(&docker, &deployment).await;
        if deployments.has_changed()? && replacing {
            retire(&docker, revision).await;
            continue;
        }
        match result {
            Ok(endpoint) => {
                if replacing {
                    save(&path, &deployment).await?;
                    live = Some(deployment);
                    if let Some(old) = previous {
                        retire(&docker, old).await;
                    }
                }
                active = Some(endpoint);
            }
            Err(error) => {
                eprintln!("Deployment {revision} failed: {error}");
                if replacing {
                    retire(&docker, revision).await;
                } else {
                    active = None;
                }
            }
        }

        if deployments.has_changed()? {
            continue;
        }
        let Some(desired) = deployments.borrow().as_ref().map(|app| app.revision) else {
            continue;
        };
        let status = if active.as_ref().is_some_and(|app| app.revision == desired) {
            ReportStatus::Live
        } else {
            ReportStatus::Failed
        };
        publish(Report {
            revision: desired,
            status,
            active: active.clone(),
        });
    }
}

async fn monitor(docker: &Docker, live: Option<&Deployment>) {
    let Some(app) = live else {
        return std::future::pending().await;
    };
    if let Err(error) = docker::wait_for_change(docker, app.revision).await {
        eprintln!("Docker events: {error}");
        sleep(Duration::from_secs(5)).await;
    }
}

async fn retire(docker: &Docker, revision: uuid::Uuid) {
    if let Err(error) = docker::remove(docker, revision).await {
        eprintln!("Failed to retire {revision}: {error}");
    }
}
