use std::{
    collections::HashMap,
    iter::once,
    net::{IpAddr, SocketAddr},
    sync::Arc,
    time::{Duration, Instant},
};

use bollard::{
    Docker,
    errors::Error,
    models::{
        ContainerCreateBody, ContainerInspectResponse, EndpointSettings, HostConfig,
        HostConfigLogConfig, NetworkingConfig, RestartPolicy, RestartPolicyNameEnum,
    },
    query_parameters::{
        CreateContainerOptionsBuilder, CreateImageOptionsBuilder, InspectImageOptions,
        ListContainersOptionsBuilder, ListImagesOptionsBuilder, LogsOptionsBuilder,
        RemoveContainerOptionsBuilder, RemoveImageOptions, RemoveVolumeOptionsBuilder,
    },
};
use futures_util::{StreamExt, TryStreamExt};
use tokio::{
    net::TcpStream,
    spawn,
    sync::{Mutex, mpsc::UnboundedSender, watch::Receiver},
    task::spawn_blocking,
    time::{sleep, timeout},
};

use crate::{
    Result,
    app_logs::cut,
    folium::Folium,
    image_files, mesh,
    protocol::{
        PrivateNetwork, ProtocolDesired, ProtocolReportPhase as Phase, ProtocolReportStep as Step,
        Report, Workload,
    },
    proxy::{Proxy, ensure_network},
    volumes,
};

pub const DEPLOYMENT_LABEL: &str = "folium.deployment";
const SERVICE_LABEL: &str = "folium.service";
const START_TIMEOUT: Duration = Duration::from_secs(60);
const LAST_REQUESTS_TIME: Duration = Duration::from_secs(3);
const HEALTHY_CHECKS: u32 = 3;
const PROXY_RETRIES: u32 = 5;
const RESTORE_WAIT: Duration = Duration::from_secs(60);
const LONGEST_RESTORE_WAIT: Duration = Duration::from_secs(3600);
const RUN_COMMAND: &str =
    r#"if [ -x /bin/bash ]; then exec /bin/bash -c "$0"; else exec /bin/sh -c "$0"; fi"#;

type Reports = UnboundedSender<Report>;

pub fn get_name(workload: &Workload) -> String {
    format!("folium-{}-{:.8}", workload.name, workload.deployment_id)
}

pub fn get_network(workload: &Workload) -> String {
    format!("folium-{}", workload.project_id)
}

pub async fn remove_container(docker: &Docker, id: &str) -> Result<()> {
    let options = RemoveContainerOptionsBuilder::new().force(true).build();
    docker.remove_container(id, Some(options)).await?;
    Ok(())
}

fn has_status(error: &Error, expected: u16) -> bool {
    matches!(error, Error::DockerResponseServerError { status_code, .. } if *status_code == expected)
}

async fn stop_and_remove(docker: &Docker, id: &str) -> Result<()> {
    match docker.stop_container(id, None).await {
        Err(error) if !has_status(&error, 404) => return Err(error.into()),
        _ => {}
    }
    let options = RemoveContainerOptionsBuilder::new().force(true).build();
    match docker.remove_container(id, Some(options)).await {
        Err(error) if !has_status(&error, 404) && !has_status(&error, 409) => {
            return Err(error.into());
        }
        _ => {}
    }
    for _ in 0..30 {
        match docker.inspect_container(id, None).await {
            Err(error) if has_status(&error, 404) => return Ok(()),
            _ => sleep(Duration::from_secs(1)).await,
        }
    }
    Err("The previous container didn’t go away.".into())
}

pub async fn list_labels(docker: &Docker) -> Result<Vec<(String, HashMap<String, String>)>> {
    let filters = HashMap::from([("label", vec![DEPLOYMENT_LABEL])]);
    let options = ListContainersOptionsBuilder::new()
        .all(true)
        .filters(&filters)
        .build();
    let containers = docker.list_containers(Some(options)).await?;
    Ok(containers
        .into_iter()
        .filter_map(|container| Some((container.id?, container.labels?)))
        .collect())
}

async fn list_built_images(docker: &Docker) -> Result<Vec<String>> {
    let filters = HashMap::from([("reference", vec!["folium/*"])]);
    let options = ListImagesOptionsBuilder::new().filters(&filters).build();
    let images = docker.list_images(Some(options)).await?;
    Ok(images
        .into_iter()
        .flat_map(|image| image.repo_tags)
        .collect())
}

fn is_wanted(
    applied: &ProtocolDesired,
    desired: &Receiver<ProtocolDesired>,
    is_match: impl Fn(&Workload) -> bool,
) -> bool {
    let latest = desired.borrow();
    let mut workloads = applied.workloads.iter().chain(&latest.workloads);
    workloads.any(is_match)
}

async fn list_unwanted(
    docker: &Docker,
    applied: &ProtocolDesired,
    desired: &Receiver<ProtocolDesired>,
) -> Result<Vec<String>> {
    let mut containers = list_labels(docker).await?;
    containers.retain(|(_, labels)| {
        let deployment_id = labels.get(DEPLOYMENT_LABEL);
        !is_wanted(applied, desired, |workload| {
            Some(&workload.deployment_id) == deployment_id
        })
    });
    Ok(containers.into_iter().map(|(id, _)| id).collect())
}

async fn remove_unwanted(
    docker: &Docker,
    applied: &ProtocolDesired,
    desired: &Receiver<ProtocolDesired>,
) -> Result<()> {
    if !list_unwanted(docker, applied, desired).await?.is_empty() {
        sleep(LAST_REQUESTS_TIME).await;
    }
    for id in list_unwanted(docker, applied, desired).await? {
        stop_and_remove(docker, &id).await?;
    }
    for image in list_built_images(docker).await? {
        if is_wanted(applied, desired, |workload| workload.image == image) {
            continue;
        }
        docker
            .remove_image(&image, None::<RemoveImageOptions>, None)
            .await?;
    }
    Ok(())
}

async fn is_mounted(docker: &Docker, service_id: &String, volume: &str) -> Result<bool> {
    for (id, labels) in list_labels(docker).await? {
        if labels.get(SERVICE_LABEL) != Some(service_id) {
            continue;
        }
        let container = docker.inspect_container(&id, None).await?;
        let binds = container.host_config.and_then(|config| config.binds);
        if binds.iter().flatten().any(|bind| bind.contains(volume)) {
            return Ok(true);
        }
    }
    Ok(false)
}

async fn remove_volumes(
    docker: &Docker,
    desired: &ProtocolDesired,
    reports: &Reports,
) -> Result<()> {
    for service_id in desired.removed_volumes.iter().flatten() {
        let is_used = desired
            .workloads
            .iter()
            .any(|workload| workload.service_id == *service_id && workload.volume_path.is_some());
        let volume = volumes::get_name(service_id);
        if is_used || is_mounted(docker, service_id, &volume).await? {
            continue;
        }
        let options = RemoveVolumeOptionsBuilder::new().force(true).build();
        match docker.remove_volume(&volume, Some(options)).await {
            Ok(()) => reports.send(Report::VolumeRemoved {
                service_id: service_id.clone(),
            })?,
            Err(error) => eprintln!("Couldn’t remove {volume}: {error}"),
        }
    }
    Ok(())
}

async fn apply_proxy(
    docker: Docker,
    proxy: Arc<Mutex<Proxy>>,
    latest: ProtocolDesired,
    desired: Receiver<ProtocolDesired>,
    reports: Reports,
) -> Result<()> {
    let mut proxy = proxy.lock().await;
    for _ in 0..=PROXY_RETRIES {
        let Err(error) = proxy.apply(&docker, &latest, &reports).await else {
            return Ok(());
        };
        let is_connected = desired.has_changed().is_ok();
        if is_connected {
            return Err(error);
        }
        eprintln!("Couldn’t apply the proxy while disconnected: {error}");
        sleep(Duration::from_secs(5)).await;
    }
    Err("The proxy never applied".into())
}

pub async fn keep_applied(
    docker: Docker,
    proxy: Arc<Mutex<Proxy>>,
    mut desired: Receiver<ProtocolDesired>,
    reports: Reports,
) {
    loop {
        let latest = desired.borrow_and_update().clone();
        let applied = async {
            let applying = apply_proxy(
                docker.clone(),
                proxy.clone(),
                latest.clone(),
                desired.clone(),
                reports.clone(),
            );
            spawn(applying).await??;
            remove_unwanted(&docker, &latest, &desired).await?;
            remove_volumes(&docker, &latest, &reports).await
        };
        let retry_seconds = match applied.await {
            Ok(()) => 60,
            Err(error) => {
                eprintln!("Couldn’t apply what Folium asked for: {error}");
                5
            }
        };
        let changed = timeout(Duration::from_secs(retry_seconds), desired.changed());
        if let Ok(Err(_)) = changed.await {
            return;
        }
    }
}

fn is_replacing(desired: &ProtocolDesired, live: &Workload) -> bool {
    let mut candidates = desired.workloads.iter().filter(|other| !other.is_live);
    candidates.any(|other| other.service_id == live.service_id)
}

async fn restore(
    docker: &Docker,
    folium: &Folium,
    workload: &Workload,
    desired: &Receiver<ProtocolDesired>,
) -> Result<()> {
    let name = get_name(workload);
    let existing = docker.inspect_container(&name, None).await;
    let state = existing
        .as_ref()
        .ok()
        .and_then(|container| container.state.as_ref());
    if state.is_some_and(|state| state.running == Some(true)) {
        return Ok(());
    }
    if existing.is_err() {
        fetch_image(docker, folium, workload, |_, _| {}).await?;
        if is_replacing(&desired.borrow(), workload) {
            return Ok(());
        }
        let mesh = desired.borrow().mesh.clone();
        let network = mesh::find_network(&mesh, workload);
        replace(docker, workload, network, &name).await?;
        if let Err(error) = join(docker, workload, network, &name).await {
            eprintln!("{name} can’t reach apps on other servers yet: {error}");
        }
    }
    docker.start_container(&name, None).await?;
    Ok(())
}

pub async fn keep_restored(docker: Docker, folium: Folium, mut desired: Receiver<ProtocolDesired>) {
    let mut failed: HashMap<String, (u32, Instant)> = HashMap::new();
    loop {
        let latest = desired.borrow_and_update().clone();
        failed.retain(|id, _| {
            latest
                .workloads
                .iter()
                .any(|live| live.deployment_id == *id)
        });
        for workload in latest.workloads.iter().filter(|workload| workload.is_live) {
            let id = &workload.deployment_id;
            let is_waiting = matches!(failed.get(id), Some((_, retry)) if *retry > Instant::now());
            if is_waiting
                || is_replacing(&latest, workload)
                || is_replacing(&desired.borrow(), workload)
            {
                continue;
            }
            match restore(&docker, &folium, workload, &desired).await {
                Ok(()) => {
                    failed.remove(id);
                }
                Err(error) => {
                    eprintln!("Couldn’t bring {} back: {error}", workload.name);
                    let attempts = failed.get(id).map_or(0, |(attempts, _)| *attempts);
                    let wait = RESTORE_WAIT
                        .saturating_mul(2u32.saturating_pow(attempts))
                        .min(LONGEST_RESTORE_WAIT);
                    failed.insert(id.clone(), (attempts + 1, Instant::now() + wait));
                }
            }
        }
        let changed = timeout(RESTORE_WAIT, desired.changed());
        if let Ok(Err(_)) = changed.await {
            return;
        }
    }
}

pub async fn deploy(
    docker: Docker,
    folium: Folium,
    workload: Workload,
    network: Option<PrivateNetwork>,
    reports: Reports,
) {
    let name = get_name(&workload);
    let network = network.as_ref();
    if let Err(error) = start(&docker, &folium, &workload, network, &name, &reports).await {
        let _ = remove_container(&docker, &name).await;
        let _ = reports.send(Report::Failed {
            deployment_id: workload.deployment_id,
            error: error.to_string(),
        });
    }
}

async fn start(
    docker: &Docker,
    folium: &Folium,
    workload: &Workload,
    network: Option<&PrivateNetwork>,
    name: &str,
    reports: &Reports,
) -> Result<()> {
    let progress = |step, internal_port| {
        reports.send(Report::Progress {
            deployment_id: workload.deployment_id.clone(),
            step,
            internal_port,
        })
    };
    let log = |phase, text: String| {
        reports.send(Report::Log {
            deployment_id: workload.deployment_id.clone(),
            phase,
            text,
        })
    };

    if docker.inspect_container(name, None).await.is_err() {
        progress(Step::Pulling, None)?;
        log(
            Phase::Deploy,
            if workload.download_path.is_some() {
                "Receiving the image from Folium".into()
            } else {
                format!("Pulling {}", workload.image)
            },
        )?;
        let deployment_id = workload.deployment_id.clone();
        let progress_reports = reports.clone();
        let on_progress = move |megabytes, total_megabytes| {
            let _ = progress_reports.send(Report::Received {
                deployment_id: deployment_id.clone(),
                megabytes,
                total_megabytes,
            });
        };
        fetch_image(docker, folium, workload, on_progress).await?;
        log(Phase::Deploy, "Image ready".into())?;
        replace(docker, workload, network, name).await?;
        if let Err(error) = join(docker, workload, network, name).await {
            let reason = format!("It can’t reach apps on other servers yet: {error}");
            log(Phase::Deploy, reason)?;
        }
    }
    progress(Step::Starting, None)?;
    let created = docker.inspect_container(name, None).await?;
    let earlier_restarts = created.restart_count.unwrap_or(0);
    docker.start_container(name, None).await?;

    let interval = match get_port(workload, &created) {
        Some(_) => Duration::from_millis(500),
        None => Duration::from_secs(1),
    };
    let health = wait_until_healthy(docker, workload, name, earlier_restarts, interval).await;
    for line in read_logs(docker, name).await? {
        log(Phase::Start, line)?;
    }
    health?;
    progress(Step::Live, get_internal_port(workload, &created))?;
    Ok(())
}

async fn fetch_image(
    docker: &Docker,
    folium: &Folium,
    workload: &Workload,
    on_progress: impl Fn(i64, i64) + Send + 'static,
) -> Result<()> {
    match &workload.download_path {
        Some(path) if !has_image(docker, &workload.image).await => {
            folium.load_image(docker, path, on_progress).await
        }
        Some(_) => Ok(()),
        None => pull(docker, &workload.image).await,
    }
}

async fn replace(
    docker: &Docker,
    workload: &Workload,
    network: Option<&PrivateNetwork>,
    name: &str,
) -> Result<()> {
    let bind = find_bind(docker, workload).await?;
    if bind.is_some() {
        remove_previous(docker, workload).await?;
    }
    create(docker, workload, network, name, bind).await
}

async fn join(
    docker: &Docker,
    workload: &Workload,
    network: Option<&PrivateNetwork>,
    name: &str,
) -> Result<()> {
    let (Some(network), Some(address)) = (network, &workload.private_address) else {
        return Ok(());
    };
    mesh::join(docker, network, name, address).await
}

async fn has_image(docker: &Docker, image: &str) -> bool {
    let options = None::<InspectImageOptions>;
    docker.inspect_image(image, options).await.is_ok()
}

pub async fn pull(docker: &Docker, image: &str) -> Result<()> {
    let has_tag = image
        .rsplit('/')
        .next()
        .is_some_and(|name| name.contains([':', '@']));
    let reference = if has_tag {
        image.into()
    } else {
        format!("{image}:latest")
    };
    let options = CreateImageOptionsBuilder::new()
        .from_image(&reference)
        .build();
    let pulled = docker
        .create_image(Some(options), None, None)
        .try_for_each(|_| async { Ok(()) })
        .await;
    if let Err(error) = pulled {
        docker
            .inspect_image(&reference, None::<InspectImageOptions>)
            .await
            .map_err(|_| error)?;
    }
    Ok(())
}

async fn remove_previous(docker: &Docker, workload: &Workload) -> Result<()> {
    for (id, labels) in list_labels(docker).await? {
        if labels.get(SERVICE_LABEL) == Some(&workload.service_id) {
            stop_and_remove(docker, &id).await?;
        }
    }
    Ok(())
}

async fn find_bind(docker: &Docker, workload: &Workload) -> Result<Option<String>> {
    let Some(path) = &workload.volume_path else {
        return Ok(None);
    };
    if workload.is_volume_file != Some(true) {
        let volume = volumes::get_name(&workload.service_id);
        return Ok(Some(format!("{volume}:{path}")));
    }
    let name = path.rsplit('/').next().unwrap_or(path);
    let folder = volumes::find_folder(docker, &workload.service_id).await?;
    if !volumes::has_file(&folder, name)? {
        let (content, access) = image_files::read(docker, workload, path).await?;
        volumes::create_file(&folder, name, &content, &access)?;
    }
    Ok(Some(format!("{}/{name}:{path}", folder.display())))
}

async fn create(
    docker: &Docker,
    workload: &Workload,
    private: Option<&PrivateNetwork>,
    name: &str,
    bind: Option<String>,
) -> Result<()> {
    let network = get_network(workload);
    ensure_network(docker, &network).await?;

    let names = once(workload.name.clone()).chain(workload.internal_name.clone());
    let endpoint = EndpointSettings {
        aliases: Some(names.collect()),
        ..Default::default()
    };
    let environment = workload.environment.iter();
    let start_command = workload.start_command.as_ref();
    let body = ContainerCreateBody {
        image: Some(workload.image.clone()),
        entrypoint: start_command
            .map(|_| ["/bin/sh", "-c", RUN_COMMAND].map(String::from).to_vec()),
        cmd: start_command
            .map(|command| vec![command.clone()])
            .or(workload.command.clone()),
        env: Some(
            environment
                .map(|(key, value)| format!("{key}={value}"))
                .collect(),
        ),
        labels: Some(HashMap::from([
            (DEPLOYMENT_LABEL.into(), workload.deployment_id.clone()),
            (SERVICE_LABEL.into(), workload.service_id.clone()),
        ])),
        host_config: Some(HostConfig {
            extra_hosts: private.map(mesh::get_extra_hosts),
            binds: bind.map(|bind| vec![bind]),
            log_config: Some(HostConfigLogConfig {
                typ: Some("json-file".into()),
                config: Some(HashMap::from([
                    ("max-size".into(), "10m".into()),
                    ("max-file".into(), "3".into()),
                ])),
            }),
            restart_policy: Some(RestartPolicy {
                name: Some(RestartPolicyNameEnum::UNLESS_STOPPED),
                ..Default::default()
            }),
            ..Default::default()
        }),
        networking_config: Some(NetworkingConfig {
            endpoints_config: Some(HashMap::from([(network, endpoint)])),
        }),
        ..Default::default()
    };
    let options = CreateContainerOptionsBuilder::new().name(name).build();
    docker.create_container(Some(options), body).await?;
    Ok(())
}

fn get_port(workload: &Workload, container: &ContainerInspectResponse) -> Option<i64> {
    let exposed = container.config.as_ref()?.exposed_ports.as_ref();
    let first_exposed = exposed.and_then(|ports| {
        let numbers = ports
            .iter()
            .filter_map(|port| port.strip_suffix("/tcp")?.parse().ok());
        numbers.min()
    });
    workload.port.or(first_exposed)
}

fn get_endpoint<'a>(
    workload: &Workload,
    container: &'a ContainerInspectResponse,
) -> Option<&'a EndpointSettings> {
    let networks = container.network_settings.as_ref()?.networks.as_ref()?;
    networks.get(&get_network(workload))
}

fn get_internal_port(workload: &Workload, container: &ContainerInspectResponse) -> Option<i64> {
    let aliases = get_endpoint(workload, container)?.aliases.as_ref()?;
    let is_named = aliases.contains(workload.internal_name.as_ref()?);
    get_port(workload, container).filter(|_| is_named)
}

pub fn get_ip(workload: &Workload, container: &ContainerInspectResponse) -> Option<IpAddr> {
    let endpoint = get_endpoint(workload, container)?;
    endpoint.ip_address.as_ref()?.parse().ok()
}

pub fn get_address(
    workload: &Workload,
    container: &ContainerInspectResponse,
) -> Option<SocketAddr> {
    let port = get_port(workload, container)?.try_into().ok()?;
    Some((get_ip(workload, container)?, port).into())
}

async fn wait_until_healthy(
    docker: &Docker,
    workload: &Workload,
    name: &str,
    earlier_restarts: i64,
    interval: Duration,
) -> Result<()> {
    let mut healthy_checks = 0;
    let mut problem = String::from("It started, but never answered on its port.");
    let checks = async {
        while healthy_checks < HEALTHY_CHECKS {
            sleep(interval).await;
            let container = docker.inspect_container(name, None).await?;
            let restarts = container.restart_count.unwrap_or(0);
            let state = container.state.clone().unwrap_or_default();
            if restarts > earlier_restarts || state.running != Some(true) {
                return Err("It stopped right after starting. The logs say why.".into());
            }
            match check(workload, &container).await {
                Ok(()) => healthy_checks += 1,
                Err(error) => {
                    healthy_checks = 0;
                    problem = error.to_string();
                }
            }
        }
        Ok(())
    };
    match timeout(START_TIMEOUT, checks).await {
        Ok(result) => result,
        Err(_) => Err(problem.into()),
    }
}

async fn check(workload: &Workload, container: &ContainerInspectResponse) -> Result<()> {
    let check = workload.health_check.as_ref();
    match get_address(workload, container) {
        Some(address) => check_address(workload, address).await,
        None if check.is_some_and(|check| check.must_succeed) => {
            Err("Its image doesn’t say which port it uses, so the health check can’t run. Add EXPOSE to it.".into())
        }
        None => Ok(()),
    }
}

async fn check_address(workload: &Workload, address: SocketAddr) -> Result<()> {
    if TcpStream::connect(address).await.is_err() {
        return Err("It started, but never answered on its port.".into());
    }
    let Some(check) = workload.health_check.clone() else {
        return Ok(());
    };
    if !check.path.starts_with('/') {
        return Err("Its health check isn’t a path, like /health.".into());
    }
    let (path, host) = (check.path.clone(), check.host.clone());
    let answer = spawn_blocking(move || {
        ureq::get(format!("http://{address}{path}"))
            .config()
            .http_status_as_error(false)
            .max_redirects(0)
            .timeout_global(Some(Duration::from_secs(5)))
            .build()
            .header("host", host)
            .call()
            .map(|response| response.status().as_u16())
    })
    .await?;
    let is_healthy = match answer {
        Ok(status) if check.must_succeed => status < 400,
        Ok(status) => status < 500,
        Err(ureq::Error::Timeout(_)) => !check.must_answer,
        Err(_) => !check.must_succeed,
    };
    if is_healthy {
        return Ok(());
    }
    let path = check.path;
    Err(match answer {
        Ok(status) => format!("It started, but {path} answers with a {status}.").into(),
        Err(_) => format!("It started, but {path} doesn’t answer.").into(),
    })
}

async fn read_logs(docker: &Docker, name: &str) -> Result<Vec<String>> {
    let options = LogsOptionsBuilder::new()
        .stdout(true)
        .stderr(true)
        .tail("20")
        .build();
    let logs = docker.logs(name, Some(options));
    Ok(logs
        .filter_map(|line| async { line.ok() })
        .map(|line| cut(line.to_string().trim_end()))
        .collect()
        .await)
}
