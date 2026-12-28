mod client;
mod docker;

use anyhow::Result;
use bollard::Docker;
use client::{
    Client, Reports,
    desired::Deployment,
    observed::{Report, ReportActive, ReportStatus},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    env,
    path::{Path, PathBuf},
    time::Duration,
};
use tokio::{fs, sync::watch, task::JoinSet, time::sleep};
use uuid::Uuid;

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
    let mut ids = HashSet::new();
    while let Some(entry) = entries.next_entry().await? {
        let path = entry.path();
        if matches!(
            path.extension().and_then(|s| s.to_str()),
            Some("json" | "cleanup")
        ) {
            ids.insert(
                path.file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or_default()
                    .parse::<Uuid>()?,
            );
        }
    }
    for id in ids {
        let path = services.join(format!("{id}.json"));
        let live: Option<Deployment> = load(&path).await?;
        anyhow::ensure!(
            live.as_ref().is_none_or(|app| app.service_id == id),
            "Wrong service file"
        );
        let (target, receiver) = watch::channel(live.clone());
        targets.insert(id, target);
        workers.spawn(reconcile(
            id,
            docker.clone(),
            path,
            live,
            receiver,
            reports.clone(),
        ));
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

#[derive(Serialize, Deserialize)]
struct Replacement {
    previous: Option<Uuid>,
    candidate: Uuid,
}

impl Replacement {
    fn obsolete(&self, live: Option<Uuid>) -> Option<Uuid> {
        if live == Some(self.candidate) {
            self.previous
        } else {
            Some(self.candidate)
        }
    }
}

async fn load<T: serde::de::DeserializeOwned>(path: &Path) -> Result<Option<T>> {
    match fs::read(path).await {
        Ok(bytes) => Ok(Some(serde_json::from_slice(&bytes)?)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.into()),
    }
}

async fn save(path: &Path, value: &impl Serialize) -> Result<()> {
    let pending = path.with_extension("pending");
    fs::write(&pending, serde_json::to_vec(value)?).await?;
    fs::rename(&pending, path).await?;
    Ok(())
}

async fn reconcile(
    id: Uuid,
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
    let cleanup = path.with_extension("cleanup");
    let mut pending: Option<Replacement> = load(&cleanup).await?;
    deployments.mark_changed();
    loop {
        if let Some(attempt) = pending.take() {
            if let Some(revision) = attempt.obsolete(live.as_ref().map(|app| app.revision)) {
                retire(&docker, revision).await;
            }
            fs::remove_file(&cleanup).await?;
        }
        let deployment = tokio::select! {
            result = deployments.changed() => {
                result?;
                deployments.borrow_and_update().clone()
            },
            () = monitor(&docker, live.as_ref(), active.is_some()) => {
                let Some(app) = &live else { continue };
                Some(app.clone())
            }
        };
        let Some(deployment) = deployment else {
            if let Some(app) = &live {
                retire(&docker, app.revision).await;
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
            let attempt = Replacement {
                previous,
                candidate: revision,
            };
            save(&cleanup, &attempt).await?;
            pending = Some(attempt);
            publish(Report {
                revision,
                status: ReportStatus::Starting,
                active: active.clone(),
            });
        }
        let result = docker::deploy(&docker, &deployment).await;
        if deployments.has_changed()? && replacing {
            continue;
        }
        match result {
            Ok(endpoint) => {
                if replacing {
                    save(&path, &deployment).await?;
                    live = Some(deployment);
                }
                active = Some(endpoint);
            }
            Err(error) => {
                eprintln!("Deployment {revision} failed: {error}");
                if !replacing {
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

async fn monitor(docker: &Docker, live: Option<&Deployment>, healthy: bool) {
    let Some(app) = live else {
        return std::future::pending().await;
    };
    if !healthy {
        return sleep(Duration::from_secs(5)).await;
    }
    if let Err(error) = docker::wait_for_change(docker, app.revision).await {
        eprintln!("Docker events: {error}");
        sleep(Duration::from_secs(5)).await;
    }
}

async fn retire(docker: &Docker, revision: Uuid) {
    while let Err(error) = docker::remove(docker, revision).await {
        eprintln!("Failed to retire {revision}: {error}");
        sleep(Duration::from_secs(5)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recovery_keeps_the_revision_committed_before_a_restart() {
        let old = Uuid::from_u128(1);
        let new = Uuid::from_u128(2);
        let replacement = Replacement {
            previous: Some(old),
            candidate: new,
        };
        assert_eq!(replacement.obsolete(Some(old)), Some(new));
        assert_eq!(replacement.obsolete(Some(new)), Some(old));

        let first = Replacement {
            previous: None,
            candidate: new,
        };
        assert_eq!(first.obsolete(None), Some(new));
        assert_eq!(first.obsolete(Some(new)), None);
    }
}
