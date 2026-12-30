use std::collections::HashMap;

use bollard::{
    Docker,
    container::LogOutput,
    exec::{StartExecOptions, StartExecResults},
    models::{
        ContainerCreateBody, ExecConfig, HostConfig, NetworkConnectRequest, NetworkCreateRequest,
        PortBinding, RestartPolicy, RestartPolicyNameEnum,
    },
    query_parameters::CreateContainerOptionsBuilder,
};
use futures_util::StreamExt;
use serde_json::{Value, json};
use tokio::{io::AsyncWriteExt, sync::mpsc::UnboundedSender};

use crate::{
    Result,
    containers::{get_name, get_network, pull, remove_container},
    protocol::{ProtocolDesired, Report, Workload},
};

const NETWORK: &str = "folium-proxy";
const TUNNEL_PROXY: &str = "folium-proxy";
pub const PUBLIC_PROXY: &str = "folium-public";
const PROXY_IMAGE: &str = "caddy:2.11.9-alpine";
const TUNNEL: &str = "folium-tunnel";
const TUNNEL_IMAGE: &str = "cloudflare/cloudflared:2026.12.2";

#[derive(Default)]
pub struct Proxy {
    applied: HashMap<&'static str, Value>,
}

impl Proxy {
    pub async fn apply(
        &mut self,
        docker: &Docker,
        desired: &ProtocolDesired,
        reports: &UnboundedSender<Report>,
    ) -> Result<()> {
        if let Some(token) = &desired.tunnel_token {
            let routes = get_routes(desired, |workload| &workload.tunnel_domains);
            let server = json!({
                "listen": [":8080"],
                "automatic_https": { "disable": true },
                "trusted_proxies": {
                    "source": "static",
                    "ranges": ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"],
                },
                "routes": to_https(routes),
            });
            self.serve(docker, desired, TUNNEL_PROXY, server).await?;
            ensure_container(docker, TUNNEL, tunnel_container(token)).await?;
        } else {
            self.applied.remove(TUNNEL_PROXY);
            remove_existing(docker, TUNNEL).await?;
            remove_existing(docker, TUNNEL_PROXY).await?;
        }

        let has_public = desired
            .workloads
            .iter()
            .any(|workload| !workload.public_domains.is_empty());
        if !has_public {
            self.applied.remove(PUBLIC_PROXY);
            remove_existing(docker, PUBLIC_PROXY).await?;
        } else {
            let routes = get_routes(desired, |workload| &workload.public_domains);
            let server = json!({ "listen": [":443"], "routes": routes });
            if let Err(error) = self.serve(docker, desired, PUBLIC_PROXY, server).await {
                let reason = error.to_string();
                let is_taken = reason.contains("already allocated") || reason.contains("in use");
                if !is_taken {
                    return Err(error);
                }
                reports.send(Report::PortsTaken {}).map_err(|_| error)?;
            }
        }
        Ok(())
    }

    async fn serve(
        &mut self,
        docker: &Docker,
        desired: &ProtocolDesired,
        name: &'static str,
        server: Value,
    ) -> Result<()> {
        ensure_network(docker, NETWORK).await?;
        let is_new = ensure_container(docker, name, proxy_container(name)).await?;
        for workload in &desired.workloads {
            if !workload.tunnel_domains.is_empty() || !workload.public_domains.is_empty() {
                connect(docker, name, &get_network(workload)).await?;
            }
        }
        let config = json!({ "apps": { "http": { "servers": { "apps": server } } } });
        if is_new || self.applied.get(name) != Some(&config) {
            load(docker, name, &config).await?;
            self.applied.insert(name, config);
        }
        Ok(())
    }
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

fn host_config(binds: Option<Vec<String>>) -> HostConfig {
    HostConfig {
        binds,
        network_mode: Some(NETWORK.into()),
        restart_policy: Some(RestartPolicy {
            name: Some(RestartPolicyNameEnum::UNLESS_STOPPED),
            ..Default::default()
        }),
        ..Default::default()
    }
}

fn proxy_container(name: &str) -> ContainerCreateBody {
    let mut host = host_config(Some(vec![format!("{name}:/data")]));
    host.sysctls = Some(HashMap::from([("net.ipv4.ip_forward".into(), "0".into())]));
    if name == PUBLIC_PROXY {
        let publish = |container: &str, port: &str| {
            let binding = PortBinding {
                host_port: Some(port.into()),
                ..Default::default()
            };
            (container.to_string(), Some(vec![binding]))
        };
        host.port_bindings = Some(HashMap::from([
            publish("80/tcp", "80"),
            publish("443/tcp", "443"),
            publish("443/udp", "443"),
        ]));
    }
    ContainerCreateBody {
        image: Some(PROXY_IMAGE.into()),
        cmd: Some(vec!["caddy".into(), "run".into(), "--resume".into()]),
        env: Some(vec!["XDG_CONFIG_HOME=/data/config".into()]),
        host_config: Some(host),
        ..Default::default()
    }
}

fn tunnel_container(token: &str) -> ContainerCreateBody {
    ContainerCreateBody {
        image: Some(TUNNEL_IMAGE.into()),
        cmd: Some(vec![
            "tunnel".into(),
            "--no-autoupdate".into(),
            "run".into(),
        ]),
        env: Some(vec![format!("TUNNEL_TOKEN={token}")]),
        host_config: Some(host_config(None)),
        ..Default::default()
    }
}

async fn ensure_container(docker: &Docker, name: &str, body: ContainerCreateBody) -> Result<bool> {
    if let Ok(container) = docker.inspect_container(name, None).await {
        let state = container.state.unwrap_or_default();
        let current = container.config.unwrap_or_default();
        let has_environment = body.env.iter().flatten().all(|variable| {
            let mut existing = current.env.iter().flatten();
            existing.any(|other| other == variable)
        });
        let sysctls = container.host_config.and_then(|host| host.sysctls);
        let wanted_sysctls = body
            .host_config
            .as_ref()
            .and_then(|host| host.sysctls.as_ref());
        if state.running == Some(true)
            && current.image == body.image
            && has_environment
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

fn to_https(routes: Vec<Value>) -> Vec<Value> {
    let redirect = json!({
        "match": [{ "header": { "X-Forwarded-Proto": ["http"] } }],
        "handle": [{
            "handler": "static_response",
            "status_code": 308,
            "headers": { "Location": ["https://{http.request.host}{http.request.uri}"] },
        }],
        "terminal": true,
    });
    [redirect].into_iter().chain(routes).collect()
}

fn get_routes(
    desired: &ProtocolDesired,
    get_domains: impl Fn(&Workload) -> &Vec<String>,
) -> Vec<Value> {
    let identify = json!({
        "match": [{ "path": ["/.well-known/folium"] }],
        "handle": [{ "handler": "static_response", "body": desired.server_id }],
        "terminal": true,
    });
    let apps = desired.workloads.iter().filter_map(|workload| {
        let domains = get_domains(workload);
        let port = workload.port?;
        (!domains.is_empty()).then(|| {
            json!({
                "match": [{ "host": domains }],
                "handle": [{
                    "handler": "reverse_proxy",
                    "upstreams": [{ "dial": format!("{}:{port}", get_name(workload)) }],
                }],
                "terminal": true,
            })
        })
    });
    let missing = json!({ "handle": [{ "handler": "static_response", "status_code": 404 }] });
    [identify]
        .into_iter()
        .chain(apps)
        .chain([missing])
        .collect()
}

async fn load(docker: &Docker, name: &str, config: &Value) -> Result<()> {
    let command = ["caddy", "reload", "--config", "-"];
    let exec = ExecConfig {
        attach_stdin: Some(true),
        attach_stdout: Some(true),
        attach_stderr: Some(true),
        cmd: Some(command.map(String::from).to_vec()),
        ..Default::default()
    };
    let id = docker.create_exec(name, exec).await?.id;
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
