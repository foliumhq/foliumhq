use std::collections::HashMap;

use bollard::{
    Docker,
    container::LogOutput,
    exec::{StartExecOptions, StartExecResults},
    models::{
        ContainerCreateBody, ExecConfig, HostConfig, NetworkConnectRequest, NetworkCreateRequest,
        PortBinding, RestartPolicy, RestartPolicyNameEnum,
    },
    query_parameters::{CreateContainerOptionsBuilder, ListContainersOptionsBuilder},
};
use futures_util::StreamExt;
use serde_json::{Value, json};
use tokio::{io::AsyncWriteExt, sync::mpsc::UnboundedSender};

use crate::{
    Result,
    containers::{get_name, get_network, pull, remove_container},
    protocol::{ProtocolDesired, Report},
};

const NETWORK: &str = "folium-proxy";
pub const PUBLIC_PROXY: &str = "folium-public";
const PROXY_IMAGE: &str = "caddy:2.11.9-alpine";
const RETIRED: [&str; 2] = ["folium-tunnel", "folium-proxy"];
const RETIRED_LABEL: &str = "folium.relay";

#[derive(Default)]
pub struct Proxy {
    applied: Option<Value>,
}

impl Proxy {
    pub async fn apply(
        &mut self,
        docker: &Docker,
        desired: &ProtocolDesired,
        reports: &UnboundedSender<Report>,
    ) -> Result<()> {
        for name in list_retired(docker).await? {
            remove_existing(docker, &name).await?;
        }
        let routes = get_routes(desired);
        if routes.is_empty() {
            self.applied = None;
            return remove_existing(docker, PUBLIC_PROXY).await;
        }
        let Err(error) = self.serve(docker, desired, public_config(routes)).await else {
            return Ok(());
        };
        let reason = error.to_string();
        if !reason.contains("already allocated") && !reason.contains("in use") {
            return Err(error);
        }
        reports.send(Report::PortsTaken {}).map_err(|_| error)?;
        Ok(())
    }

    async fn serve(
        &mut self,
        docker: &Docker,
        desired: &ProtocolDesired,
        config: Value,
    ) -> Result<()> {
        ensure_network(docker, NETWORK).await?;
        if ensure_container(docker, PUBLIC_PROXY, proxy_container()).await? {
            self.applied = None;
        }
        for workload in &desired.workloads {
            if !workload.direct_domains.is_empty() {
                connect(docker, PUBLIC_PROXY, &get_network(workload)).await?;
            }
        }
        if self.applied.as_ref() != Some(&config) {
            load(docker, &config).await?;
            self.applied = Some(config);
        }
        Ok(())
    }
}

async fn list_retired(docker: &Docker) -> Result<Vec<String>> {
    let filters = HashMap::from([("label", vec![RETIRED_LABEL])]);
    let options = ListContainersOptionsBuilder::new()
        .all(true)
        .filters(&filters)
        .build();
    let containers = docker.list_containers(Some(options)).await?;
    let labelled = containers.into_iter().filter_map(|container| container.id);
    Ok(RETIRED
        .map(String::from)
        .into_iter()
        .chain(labelled)
        .collect())
}

pub async fn ensure_network(docker: &Docker, name: &str) -> Result<()> {
    if docker.inspect_network(name, None).await.is_err() {
        let request = NetworkCreateRequest {
            name: name.into(),
            ..Default::default()
        };
        if let Err(error) = docker.create_network(request).await {
            let created_meanwhile = docker.inspect_network(name, None).await;
            created_meanwhile.map_err(|_| error)?;
        }
    }
    Ok(())
}

async fn remove_existing(docker: &Docker, name: &str) -> Result<()> {
    if docker.inspect_container(name, None).await.is_ok() {
        remove_container(docker, name).await?;
    }
    Ok(())
}

fn public_config(routes: Vec<Value>) -> Value {
    let issuer = json!({ "module": "acme", "challenges": { "http": { "disabled": true } } });
    json!({
        "apps": {
            "http": { "servers": { "apps": { "listen": [":443"], "routes": routes } } },
            "tls": { "automation": { "policies": [{ "issuers": [issuer] }] } },
        },
    })
}

fn proxy_container() -> ContainerCreateBody {
    let publish = |container: &str, port: &str| {
        let binding = PortBinding {
            host_port: Some(port.into()),
            ..Default::default()
        };
        (container.to_string(), Some(vec![binding]))
    };
    let ports = HashMap::from([
        publish("80/tcp", "80"),
        publish("443/tcp", "443"),
        publish("443/udp", "443"),
    ]);
    ContainerCreateBody {
        image: Some(PROXY_IMAGE.into()),
        cmd: Some(vec!["caddy".into(), "run".into(), "--resume".into()]),
        env: Some(vec!["XDG_CONFIG_HOME=/data/config".into()]),
        host_config: Some(HostConfig {
            binds: Some(vec![format!("{PUBLIC_PROXY}:/data")]),
            network_mode: Some(NETWORK.into()),
            port_bindings: Some(ports),
            restart_policy: Some(RestartPolicy {
                name: Some(RestartPolicyNameEnum::UNLESS_STOPPED),
                ..Default::default()
            }),
            sysctls: Some(HashMap::from([("net.ipv4.ip_forward".into(), "0".into())])),
            ..Default::default()
        }),
        ..Default::default()
    }
}

fn has_ports(host: Option<&HostConfig>) -> bool {
    let bindings = host.and_then(|host| host.port_bindings.as_ref());
    bindings.is_some_and(|bindings| !bindings.is_empty())
}

async fn ensure_container(docker: &Docker, name: &str, body: ContainerCreateBody) -> Result<bool> {
    if let Ok(container) = docker.inspect_container(name, None).await {
        let state = container.state.unwrap_or_default();
        let current = container.config.unwrap_or_default();
        let has_environment = body.env.iter().flatten().all(|variable| {
            let mut existing = current.env.iter().flatten();
            existing.any(|other| other == variable)
        });
        let has_same_ports =
            has_ports(container.host_config.as_ref()) == has_ports(body.host_config.as_ref());
        let sysctls = container.host_config.and_then(|host| host.sysctls);
        let wanted_sysctls = body
            .host_config
            .as_ref()
            .and_then(|host| host.sysctls.as_ref());
        if state.running == Some(true)
            && current.image == body.image
            && has_environment
            && has_same_ports
            && sysctls.as_ref() == wanted_sysctls
        {
            return Ok(false);
        }
    }
    if let Some(image) = &body.image {
        pull(docker, image).await?;
    }
    remove_existing(docker, name).await?;
    let options = CreateContainerOptionsBuilder::new().name(name).build();
    docker.create_container(Some(options), body).await?;
    if let Err(error) = docker.start_container(name, None).await {
        remove_container(docker, name).await?;
        return Err(error.into());
    }
    Ok(true)
}

async fn connect(docker: &Docker, name: &str, network: &str) -> Result<()> {
    let container = docker.inspect_container(name, None).await?;
    let networks = container
        .network_settings
        .and_then(|settings| settings.networks);
    if networks.is_some_and(|networks| networks.contains_key(network)) {
        return Ok(());
    }
    let request = NetworkConnectRequest {
        container: name.into(),
        ..Default::default()
    };
    docker.connect_network(network, request).await?;
    Ok(())
}

fn get_routes(desired: &ProtocolDesired) -> Vec<Value> {
    let apps: Vec<Value> = desired
        .workloads
        .iter()
        .filter_map(|workload| {
            let domains = &workload.direct_domains;
            let port = workload.port?;
            (!domains.is_empty()).then(|| {
                json!({
                    "match": [{ "host": domains }],
                    "handle": [{
                        "handler": "reverse_proxy",
                        "headers": { "request": { "set": { "X-Real-Ip": ["{http.request.remote.host}"] } } },
                        "upstreams": [{ "dial": format!("{}:{port}", get_name(workload)) }],
                    }],
                    "terminal": true,
                })
            })
        })
        .collect();
    if apps.is_empty() {
        return apps;
    }
    let identify = json!({
        "match": [{ "path": ["/.well-known/folium"] }],
        "handle": [{ "handler": "static_response", "body": desired.server_id }],
        "terminal": true,
    });
    let missing = json!({ "handle": [{ "handler": "static_response", "status_code": 404 }] });
    [vec![identify], apps, vec![missing]].concat()
}

async fn load(docker: &Docker, config: &Value) -> Result<()> {
    let command = ["caddy", "reload", "--config", "-"];
    let exec = ExecConfig {
        attach_stdin: Some(true),
        attach_stdout: Some(true),
        attach_stderr: Some(true),
        cmd: Some(command.iter().map(|part| part.to_string()).collect()),
        ..Default::default()
    };
    let id = docker.create_exec(PUBLIC_PROXY, exec).await?.id;
    let started = docker.start_exec(&id, None::<StartExecOptions>).await?;
    let StartExecResults::Attached {
        mut output,
        mut input,
    } = started
    else {
        return Err("The proxy didn’t take its configuration".into());
    };
    input.write_all(config.to_string().as_bytes()).await?;
    input.shutdown().await?;
    let mut answer = String::new();
    while let Some(line) = output.next().await {
        answer += &LogOutput::to_string(&line?);
    }
    match docker.inspect_exec(&id).await?.exit_code {
        Some(0) => Ok(()),
        _ => Err(answer.into()),
    }
}
