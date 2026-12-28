use crate::client::{desired::Deployment, observed::ReportActive};
use anyhow::{Context, Result, bail, ensure};
use bollard::{
    Docker,
    errors::Error,
    models::{ContainerCreateBody, HostConfig, PortBinding, RestartPolicy, RestartPolicyNameEnum},
    query_parameters::{
        CreateContainerOptionsBuilder, CreateImageOptionsBuilder, EventsOptionsBuilder,
        RemoveContainerOptionsBuilder,
    },
};
use futures_util::TryStreamExt;
use std::{collections::HashMap, num::NonZeroU16, time::Duration};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpStream,
    time::{sleep, timeout},
};
use uuid::Uuid;

const LABEL: &str = "folium.revision";

pub async fn remove(docker: &Docker, revision: Uuid) -> Result<()> {
    let name = format!("folium-{revision}");
    let container = match docker.inspect_container(&name, None).await {
        Err(Error::DockerResponseServerError {
            status_code: 404, ..
        }) => return Ok(()),
        result => result?,
    };
    let labels = container
        .config
        .and_then(|config| config.labels)
        .unwrap_or_default();
    ensure!(
        labels.get(LABEL) == Some(&revision.to_string()),
        "Unmanaged container"
    );
    docker
        .remove_container(
            &container.id.context("Missing container id")?,
            Some(RemoveContainerOptionsBuilder::default().force(true).build()),
        )
        .await?;
    Ok(())
}

async fn create(docker: &Docker, deployment: &Deployment) -> Result<()> {
    let mut image = deployment.image.to_string();
    let name = image.rsplit('/').next().unwrap_or_default();
    if !name.contains([':', '@']) {
        image.push_str(":latest");
    }
    ensure!(!image.ends_with([':', '@']), "Missing image tag or digest");
    match docker
        .inspect_image(
            &image,
            None::<bollard::query_parameters::InspectImageOptions>,
        )
        .await
    {
        Ok(_) => {}
        Err(Error::DockerResponseServerError {
            status_code: 404, ..
        }) => {
            docker
                .create_image(
                    Some(
                        CreateImageOptionsBuilder::default()
                            .from_image(&image)
                            .build(),
                    ),
                    None,
                    None,
                )
                .try_for_each(|_| async { Ok(()) })
                .await?;
        }
        Err(error) => return Err(error.into()),
    }
    let revision = deployment.revision.to_string();
    let port = format!("{}/tcp", deployment.port);
    let binding = PortBinding {
        host_ip: Some("127.0.0.1".into()),
        host_port: Some(String::new()),
    };
    let config = ContainerCreateBody {
        image: Some(image),
        labels: Some(HashMap::from([(LABEL.into(), revision.clone())])),
        exposed_ports: Some(vec![port.clone()]),
        host_config: Some(HostConfig {
            port_bindings: Some(HashMap::from([(port, Some(vec![binding]))])),
            restart_policy: Some(RestartPolicy {
                name: Some(RestartPolicyNameEnum::UNLESS_STOPPED),
                ..Default::default()
            }),
            ..Default::default()
        }),
        ..Default::default()
    };
    let options = CreateContainerOptionsBuilder::default()
        .name(&format!("folium-{revision}"))
        .build();
    let container = docker.create_container(Some(options), config).await?;
    docker.start_container(&container.id, None).await?;
    Ok(())
}

pub async fn deploy(docker: &Docker, deployment: &Deployment) -> Result<ReportActive> {
    let revision = deployment.revision;
    let name = format!("folium-{revision}");
    match docker.inspect_container(&name, None).await {
        Err(Error::DockerResponseServerError {
            status_code: 404, ..
        }) => create(docker, deployment).await?,
        result => {
            let container = result?;
            let labels = container
                .config
                .and_then(|config| config.labels)
                .unwrap_or_default();
            ensure!(
                labels.get(LABEL) == Some(&revision.to_string()),
                "Unmanaged container"
            );
            if container.state.and_then(|state| state.running) != Some(true) {
                docker
                    .start_container(&container.id.context("Missing container id")?, None)
                    .await?;
            }
        }
    }
    let info = docker.inspect_container(&name, None).await?;
    let ports = info
        .network_settings
        .and_then(|network| network.ports)
        .context("No ports published")?;
    let port = ports
        .get(&format!("{}/tcp", deployment.port))
        .and_then(Option::as_ref)
        .and_then(|bindings| bindings.first())
        .filter(|binding| binding.host_ip.as_deref() == Some("127.0.0.1"))
        .and_then(|binding| binding.host_port.as_deref())
        .context("Missing loopback port")?
        .parse()?;
    timeout(Duration::from_secs(30), async {
        loop {
            if matches!(
                timeout(Duration::from_secs(2), healthy(port)).await,
                Ok(Ok(()))
            ) {
                break;
            }
            sleep(Duration::from_millis(500)).await;
        }
    })
    .await
    .context("HTTP readiness timed out")?;
    Ok(ReportActive { revision, port })
}

async fn healthy(port: NonZeroU16) -> Result<()> {
    let mut stream = TcpStream::connect((std::net::Ipv4Addr::LOCALHOST, port.get())).await?;
    stream
        .write_all(b"GET / HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")
        .await?;
    let mut response = [0; 12];
    stream.read_exact(&mut response).await?;
    if !response.starts_with(b"HTTP/1.") || !matches!(response[9], b'2' | b'3') {
        bail!("Application is not healthy")
    }
    Ok(())
}

pub async fn wait_for_change(docker: &Docker, revision: Uuid) -> Result<()> {
    let label = format!("{LABEL}={revision}");
    let filters = HashMap::from([
        ("type", vec!["container"]),
        ("label", vec![label.as_str()]),
        ("event", vec!["die", "destroy", "start"]),
    ]);
    let options = EventsOptionsBuilder::default().filters(&filters).build();
    let mut events = docker.events(Some(options));
    let event = events.try_next().await?.context("Docker disconnected")?;
    if event.action.as_deref() == Some("die")
        && let Ok(next) = timeout(Duration::from_secs(3), events.try_next()).await
    {
        next?.context("Docker disconnected")?;
    }
    Ok(())
}
