use std::{
    collections::HashMap,
    time::{Duration, Instant},
};

use bollard::{
    Docker,
    models::{ContainerCreateBody, HostConfig},
    query_parameters::{
        CreateContainerOptionsBuilder, ListContainersOptionsBuilder, RemoveVolumeOptionsBuilder,
        RenameContainerOptionsBuilder, RestartContainerOptionsBuilder,
    },
};
use tokio::{
    sync::{Mutex, watch::Receiver},
    time::{sleep, timeout},
};

use crate::{
    Result,
    containers::{get_name, pull, read_logs, remove_container},
    protocol::{ProtocolDesired, Workload},
};

const GATEWAY_LABEL: &str = "folium.gateway";

pub fn get_gateway_name(workload: &Workload) -> String {
    format!("{}-gateway", get_name(workload))
}

fn get_shared_volume(deployment_id: &str) -> String {
    format!("folium-shared-{deployment_id}")
}

pub fn beside(workload: &Workload) -> HostConfig {
    let volume = get_shared_volume(&workload.deployment_id);
    HostConfig {
        network_mode: Some(format!("container:{}", get_name(workload))),
        binds: Some(vec![format!("{volume}:/shared")]),
        ..Default::default()
    }
}

pub fn list_variables(environment: &HashMap<String, String>) -> Vec<String> {
    let variables = environment.iter();
    variables
        .map(|(key, value)| format!("{key}={value}"))
        .collect()
}

async fn find_start(docker: &Docker, name: &str) -> Option<String> {
    let container = docker.inspect_container(name, None).await.ok()?;
    let state = container.state?;
    state.started_at.filter(|_| state.running == Some(true))
}

pub async fn is_ready(docker: &Docker, workload: &Workload) -> bool {
    let database = find_start(docker, &get_name(workload)).await;
    let gateway = find_start(docker, &get_gateway_name(workload)).await;
    database.is_some() && gateway > database
}

static STARTING: Mutex<()> = Mutex::const_new(());

pub async fn ensure(docker: &Docker, workload: &Workload) -> Result<()> {
    let Some(gateway) = &workload.gateway else {
        return Ok(());
    };
    let _starting = STARTING.lock().await;
    let database = get_name(workload);
    if find_start(docker, &database).await.is_none() || is_ready(docker, workload).await {
        return Ok(());
    }

    let name = get_gateway_name(workload);
    let starting = format!("{name}-starting");
    let redirect = format!("{name}-redirect");
    let labels = HashMap::from([(GATEWAY_LABEL.into(), workload.deployment_id.clone())]);
    let _ = remove_container(docker, &redirect).await;
    if gateway.environment.is_empty() {
        let _ = rename(docker, &name, &starting).await;
        let options = RestartContainerOptionsBuilder::new().t(1).build();
        docker.restart_container(&starting, Some(options)).await?;
    } else {
        pull(docker, &gateway.image).await?;
        pull(docker, &gateway.redirect_image).await?;
        for old in [&name, &starting] {
            let _ = remove_container(docker, old).await;
        }
        let body = ContainerCreateBody {
            image: Some(gateway.image.clone()),
            entrypoint: Some(gateway.command.clone()),
            user: Some("root".into()),
            env: Some(list_variables(&gateway.environment)),
            labels: Some(labels.clone()),
            host_config: Some(beside(workload)),
            ..Default::default()
        };
        start(docker, &starting, body).await?;
    }
    loop {
        let has_stopped = find_start(docker, &starting).await.is_none();
        let lines = read_logs(docker, &starting).await?;
        if has_stopped {
            return Err(lines.last().cloned().unwrap_or_default().into());
        }
        if lines.iter().any(|line| line.contains("process up")) {
            break;
        }
        sleep(Duration::from_millis(200)).await;
    }

    let body = ContainerCreateBody {
        image: Some(gateway.redirect_image.clone()),
        entrypoint: Some(gateway.redirect_command.clone()),
        labels: Some(labels),
        host_config: Some(HostConfig {
            cap_add: Some(["NET_ADMIN", "NET_RAW"].map(String::from).to_vec()),
            ..beside(workload)
        }),
        ..Default::default()
    };
    start(docker, &redirect, body).await?;
    while find_start(docker, &redirect).await.is_some() {
        sleep(Duration::from_millis(100)).await;
    }
    let finished = docker.inspect_container(&redirect, None).await?;
    let exit_code = finished.state.and_then(|state| state.exit_code);
    if exit_code != Some(0) {
        let lines = read_logs(docker, &redirect).await?;
        return Err(lines.join(" ").into());
    }
    remove_container(docker, &redirect).await?;
    rename(docker, &starting, &name).await
}

pub async fn keep_running(docker: Docker, mut desired: Receiver<Option<ProtocolDesired>>) {
    let mut failed: HashMap<String, (u32, Instant)> = HashMap::new();
    loop {
        let latest = desired.borrow_and_update().clone();
        let workloads = latest.into_iter().flat_map(|latest| latest.workloads);
        for workload in workloads.filter(|workload| workload.is_live) {
            let id = workload.deployment_id.clone();
            let (attempts, retry) = failed.get(&id).copied().unwrap_or((0, Instant::now()));
            if retry > Instant::now() {
                continue;
            }
            if let Err(error) = ensure(&docker, &workload).await {
                eprintln!("Couldn’t keep {} reachable: {error}", workload.name);
                let wait = Duration::from_secs(10 << attempts.min(5));
                failed.insert(id, (attempts + 1, Instant::now() + wait));
            } else {
                failed.remove(&id);
            }
        }
        match timeout(Duration::from_secs(3), desired.changed()).await {
            Ok(Ok(())) => failed.clear(),
            Ok(Err(_)) => return,
            Err(_) => {}
        }
    }
}

async fn rename(docker: &Docker, from: &str, to: &str) -> Result<()> {
    let options = RenameContainerOptionsBuilder::new().name(to).build();
    docker.rename_container(from, options).await?;
    Ok(())
}

async fn start(docker: &Docker, name: &str, body: ContainerCreateBody) -> Result<()> {
    let options = CreateContainerOptionsBuilder::new().name(name).build();
    docker.create_container(Some(options), body).await?;
    docker.start_container(name, None).await?;
    Ok(())
}

pub async fn remove_unwanted(docker: &Docker, desired: &Receiver<ProtocolDesired>) -> Result<()> {
    let filters = HashMap::from([("label", vec![GATEWAY_LABEL])]);
    let options = ListContainersOptionsBuilder::new()
        .all(true)
        .filters(&filters)
        .build();
    for container in docker.list_containers(Some(options)).await? {
        let (Some(id), Some(labels)) = (container.id, container.labels) else {
            continue;
        };
        let Some(deployment_id) = labels.get(GATEWAY_LABEL) else {
            continue;
        };
        let is_wanted =
            desired.borrow().workloads.iter().any(|workload| {
                workload.gateway.is_some() && workload.deployment_id == *deployment_id
            });
        if is_wanted {
            continue;
        }
        remove_container(docker, &id).await?;
        let options = RemoveVolumeOptionsBuilder::new().force(true).build();
        let _ = docker
            .remove_volume(&get_shared_volume(deployment_id), Some(options))
            .await;
    }
    Ok(())
}
