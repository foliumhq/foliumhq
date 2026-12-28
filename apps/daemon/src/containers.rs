use std::{collections::HashMap, net::SocketAddr, time::Duration};

use bollard::{
    Docker,
    models::{
        ContainerCreateBody, ContainerInspectResponse, EndpointSettings, HostConfig,
        NetworkCreateRequest, NetworkingConfig, RestartPolicy, RestartPolicyNameEnum,
    },
    query_parameters::{
        CreateContainerOptionsBuilder, CreateImageOptionsBuilder, InspectImageOptions,
        ListContainersOptionsBuilder, LogsOptionsBuilder, RemoveContainerOptionsBuilder,
    },
};
use futures_util::{StreamExt, TryStreamExt};
use tokio::{net::TcpStream, sync::mpsc::UnboundedSender, time::sleep};

use crate::{
    Result,
    folium::Folium,
    protocol::{ProtocolReportPhase as Phase, ProtocolReportStep as Step, Report, Workload},
};

const DEPLOYMENT_LABEL: &str = "folium.deployment";
const SERVICE_LABEL: &str = "folium.service";
const START_ATTEMPTS: u32 = 60;

type Reports = UnboundedSender<Report>;

async fn remove_container(docker: &Docker, id: &str) -> Result<()> {
    let options = RemoveContainerOptionsBuilder::new().force(true).build();
    docker.remove_container(id, Some(options)).await?;
    Ok(())
}

async fn list_labels(docker: &Docker) -> Result<Vec<(String, HashMap<String, String>)>> {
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

pub async fn remove_unwanted(docker: &Docker, workloads: &[Workload]) -> Result<()> {
    for (id, labels) in list_labels(docker).await? {
        let is_wanted = workloads
            .iter()
            .any(|workload| labels.get(DEPLOYMENT_LABEL) == Some(&workload.deployment_id));
        if !is_wanted {
            remove_container(docker, &id).await?;
        }
    }
    Ok(())
}

pub async fn deploy(docker: Docker, folium: Folium, workload: Workload, reports: Reports) {
    let name = format!("folium-{}-{:.8}", workload.name, workload.deployment_id);
    if let Err(error) = start(&docker, &folium, &workload, &name, &reports).await {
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
    name: &str,
    reports: &Reports,
) -> Result<()> {
    let progress = |step| {
        reports.send(Report::Progress {
            deployment_id: workload.deployment_id.clone(),
            step,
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
        progress(Step::Pulling)?;
        log(
            Phase::Deploy,
            if workload.download_path.is_some() {
                "Receiving the image from Folium".into()
            } else {
                format!("Pulling {}", workload.image)
            },
        )?;
        match &workload.download_path {
            Some(path) => folium.load_image(docker, path).await?,
            None => pull(docker, &workload.image).await?,
        }
        log(Phase::Deploy, "Image ready".into())?;
        if workload.volume_path.is_some() {
            remove_previous(docker, workload).await?;
        }
        create(docker, workload, name).await?;
    }
    progress(Step::Starting)?;
    docker.start_container(name, None).await?;

    let health = wait_until_healthy(docker, workload, name).await;
    for line in read_logs(docker, name).await? {
        log(Phase::Start, line)?;
    }
    health?;
    progress(Step::Live)?;
    Ok(())
}

async fn pull(docker: &Docker, image: &str) -> Result<()> {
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
            docker.stop_container(&id, None).await?;
            remove_container(docker, &id).await?;
        }
    }
    Ok(())
}

async fn create(docker: &Docker, workload: &Workload, name: &str) -> Result<()> {
    let network = format!("folium-{}", workload.project_id);
    if docker.inspect_network(&network, None).await.is_err() {
        let request = NetworkCreateRequest {
            name: network.clone(),
            ..Default::default()
        };
        docker.create_network(request).await?;
    }

    let endpoint = EndpointSettings {
        aliases: Some(vec![workload.name.clone()]),
        ..Default::default()
    };
    let environment = workload.environment.iter();
    let volume = workload.volume_path.as_ref();
    let body = ContainerCreateBody {
        image: Some(workload.image.clone()),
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
            binds: volume.map(|path| vec![format!("folium-{}:{path}", workload.service_id)]),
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

fn get_address(workload: &Workload, container: &ContainerInspectResponse) -> Option<SocketAddr> {
    let exposed = container.config.as_ref()?.exposed_ports.as_ref();
    let first_exposed = exposed.and_then(|ports| {
        let numbers = ports
            .iter()
            .filter_map(|port| port.strip_suffix("/tcp")?.parse().ok());
        numbers.min()
    });
    let port = workload.port.or(first_exposed)?;
    let networks = container.network_settings.as_ref()?.networks.as_ref()?;
    let ip = networks.values().next()?.ip_address.as_ref()?;
    format!("{ip}:{port}").parse().ok()
}

async fn wait_until_healthy(docker: &Docker, workload: &Workload, name: &str) -> Result<()> {
    for attempt in 0..START_ATTEMPTS {
        sleep(Duration::from_secs(1)).await;
        let container = docker.inspect_container(name, None).await?;
        let restarts = container.restart_count.unwrap_or(0);
        let state = container.state.clone().unwrap_or_default();
        if restarts > 0 || state.running != Some(true) {
            return Err("It stopped right after starting. The logs say why.".into());
        }
        match get_address(workload, &container) {
            Some(address) if TcpStream::connect(address).await.is_ok() => return Ok(()),
            None if attempt >= 3 => return Ok(()),
            _ => {}
        }
    }
    Err("It started, but never answered on its port.".into())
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
        .map(|line| line.to_string().trim_end().to_string())
        .collect()
        .await)
}
