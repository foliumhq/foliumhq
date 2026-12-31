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
    protocol::{ProtocolDesired, Relay, Report, Workload},
};

const NETWORK: &str = "folium-proxy";
const TUNNEL_PROXY: &str = "folium-proxy";
pub const PUBLIC_PROXY: &str = "folium-public";
const PROXY_IMAGE: &str = "caddy:2.11.9-alpine";
const TUNNEL: &str = "folium-tunnel";
const TUNNEL_IMAGE: &str = "cloudflare/cloudflared:2026.12.2";
const RELAY: &str = "folium-relay";
const RELAY_LABEL: &str = "folium.relay";
const RELAY_IMAGE: &str = "fatedier/frpc:v0.73.0";
const RELAY_START: &str =
    r#"[ -f /frpc.json ] || printf %s "$RELAY" > /frpc.json; exec frpc -c /frpc.json"#;
const RELAY_RELOAD: &str = "cat > /frpc.json
for _ in 1 2 3 4 5 6 7 8 9 10; do
    frpc reload -c /frpc.json && exit
    sleep 0.5
done
exit 1";
const PRIVATE_RANGES: [&str; 3] = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"];

#[derive(Default)]
pub struct Proxy {
    applied: HashMap<String, Value>,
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
                    "ranges": PRIVATE_RANGES,
                },
                "routes": to_https(routes),
            });
            let config = json!({ "apps": { "http": { "servers": { "apps": server } } } });
            self.serve(docker, desired, TUNNEL_PROXY, config).await?;
            ensure_container(docker, TUNNEL, tunnel_container(token)).await?;
        } else {
            self.applied.remove(TUNNEL_PROXY);
            remove_existing(docker, TUNNEL).await?;
            remove_existing(docker, TUNNEL_PROXY).await?;
        }

        let relayed = self.connect_relays(docker, desired).await;
        let has_public = desired
            .workloads
            .iter()
            .any(|workload| !workload.public_domains.is_empty());
        if !has_public {
            self.applied.remove(PUBLIC_PROXY);
            remove_existing(docker, PUBLIC_PROXY).await?;
        } else {
            let routes = get_routes(desired, |workload| &workload.public_domains);
            let config = public_config(routes, opens_ports(desired));
            if let Err(error) = self.serve(docker, desired, PUBLIC_PROXY, config).await {
                let reason = error.to_string();
                let is_taken = reason.contains("already allocated") || reason.contains("in use");
                if !is_taken {
                    return Err(error);
                }
                reports.send(Report::PortsTaken {}).map_err(|_| error)?;
            }
        }
        relayed
    }

    async fn connect_relays(&mut self, docker: &Docker, desired: &ProtocolDesired) -> Result<()> {
        let is_used = |relay: &&Relay| !relay.domains.is_empty() || !relay.ports.is_empty();
        let relay = desired.relay.as_ref().filter(is_used);
        let addresses = relay.map(get_addresses).unwrap_or_default();
        let wanted: Vec<(String, String)> = addresses
            .into_iter()
            .enumerate()
            .map(|(index, address)| (get_relay_name(index, &address), address))
            .collect();
        for name in list_relays(docker).await? {
            if !wanted.iter().any(|(wanted, _)| *wanted == name) {
                self.applied.remove(&name);
                remove_existing(docker, &name).await?;
            }
        }
        let Some(relay) = relay else {
            self.applied.remove(RELAY);
            return remove_existing(docker, RELAY).await;
        };
        let mut connected = Ok(());
        for (name, address) in wanted {
            let connecting = self.connect_relay(docker, desired, relay, name, &address);
            connected = connected.and(connecting.await);
        }
        connected
    }

    async fn connect_relay(
        &mut self,
        docker: &Docker,
        desired: &ProtocolDesired,
        relay: &Relay,
        name: String,
        address: &str,
    ) -> Result<()> {
        let mut config = json!({
            "serverAddr": address,
            "serverPort": 443,
            "user": desired.server_id,
            "loginFailExit": false,
            "udpPacketSize": 65535,
            "transport": {
                "heartbeatInterval": 30,
                "tls": { "disableCustomTLSFirstByte": false },
            },
            "webServer": { "addr": "127.0.0.1", "port": 7400 },
        });
        ensure_network(docker, NETWORK).await?;
        if ensure_container(docker, &name, relay_container(&config)).await? {
            self.applied.remove(&name);
        }
        let domains = relay.domains.iter().map(|domain| {
            json!({
                "name": domain.name,
                "type": "https",
                "localIP": PUBLIC_PROXY,
                "localPort": 443,
                "customDomains": [domain.name],
                "transport": { "proxyProtocolVersion": "v2" },
                "metadatas": { "permission": domain.permission },
            })
        });
        let mut proxies: Vec<Value> = domains.collect();
        for port in &relay.ports {
            let mut workloads = desired.workloads.iter();
            let is_owner = |workload: &&Workload| workload.deployment_id == port.deployment_id;
            let Some(workload) = workloads.find(is_owner) else {
                continue;
            };
            let (app, network) = (get_name(workload), get_network(workload));
            ensure_network(docker, &network).await?;
            connect(docker, &name, &network).await?;
            proxies.push(json!({
                "name": format!("{}-{}", port.protocol, port.public_port),
                "type": port.protocol,
                "localIP": app,
                "localPort": port.port,
                "remotePort": port.public_port,
                "metadatas": {
                    "permission": port.permission,
                    "address": find_address(docker, &app, &network).await,
                },
            }));
        }
        config["proxies"] = proxies.into();
        if self.applied.get(&name) != Some(&config) {
            load(docker, &name, &["sh", "-c", RELAY_RELOAD], &config).await?;
            self.applied.insert(name, config);
        }
        Ok(())
    }

    async fn serve(
        &mut self,
        docker: &Docker,
        desired: &ProtocolDesired,
        name: &str,
        config: Value,
    ) -> Result<()> {
        ensure_network(docker, NETWORK).await?;
        let is_new = ensure_container(
            docker,
            name,
            proxy_container(name, name == PUBLIC_PROXY && opens_ports(desired)),
        )
        .await?;
        for workload in &desired.workloads {
            if !workload.tunnel_domains.is_empty() || !workload.public_domains.is_empty() {
                connect(docker, name, &get_network(workload)).await?;
            }
        }
        if is_new {
            self.applied.remove(name);
        }
        if self.applied.get(name) != Some(&config) {
            let command = ["caddy", "reload", "--config", "-"];
            load(docker, name, &command, &config).await?;
            self.applied.insert(name.into(), config);
        }
        Ok(())
    }
}

fn get_addresses(relay: &Relay) -> Vec<String> {
    let addresses = relay.addresses.clone();
    addresses.unwrap_or_else(|| vec![relay.address.clone()])
}

fn get_relay_name(index: usize, address: &str) -> String {
    match index {
        0 => RELAY.into(),
        _ => format!("{RELAY}-{address}"),
    }
}

async fn list_relays(docker: &Docker) -> Result<Vec<String>> {
    let filters = HashMap::from([("label", vec![RELAY_LABEL])]);
    let options = ListContainersOptionsBuilder::new()
        .all(true)
        .filters(&filters)
        .build();
    let containers = docker.list_containers(Some(options)).await?;
    let names = containers
        .into_iter()
        .filter_map(|container| container.names);
    Ok(names
        .flatten()
        .map(|name| name.trim_start_matches('/').into())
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

fn opens_ports(desired: &ProtocolDesired) -> bool {
    desired.opens_ports.unwrap_or(true)
}

fn public_config(routes: Vec<Value>, opens_ports: bool) -> Value {
    let protocols: &[&str] = if opens_ports {
        &["h1", "h2", "h3"]
    } else {
        &["h1", "h2"]
    };
    let server = json!({
        "listen": [":443"],
        "protocols": protocols,
        "listener_wrappers": [
            { "wrapper": "proxy_protocol", "timeout": "5s", "allow": PRIVATE_RANGES },
            { "wrapper": "tls" },
        ],
        "routes": routes,
    });
    let issuer = json!({ "module": "acme", "challenges": { "http": { "disabled": true } } });
    json!({
        "apps": {
            "http": { "servers": { "apps": server } },
            "tls": { "automation": { "policies": [{ "issuers": [issuer] }] } },
        },
    })
}

fn without_forwarding() -> Option<HashMap<String, String>> {
    Some(HashMap::from([("net.ipv4.ip_forward".into(), "0".into())]))
}

fn proxy_container(name: &str, opens_ports: bool) -> ContainerCreateBody {
    let mut host = host_config(Some(vec![format!("{name}:/data")]));
    host.sysctls = without_forwarding();
    if opens_ports {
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

fn relay_container(config: &Value) -> ContainerCreateBody {
    let mut host = host_config(None);
    host.sysctls = without_forwarding();
    ContainerCreateBody {
        image: Some(RELAY_IMAGE.into()),
        entrypoint: Some(vec!["sh".into(), "-c".into(), RELAY_START.into()]),
        env: Some(vec![format!("RELAY={config}")]),
        labels: Some(HashMap::from([(RELAY_LABEL.into(), String::new())])),
        host_config: Some(host),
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

async fn find_address(docker: &Docker, name: &str, network: &str) -> String {
    let container = docker.inspect_container(name, None).await.ok();
    let networks = container
        .and_then(|container| container.network_settings)
        .and_then(|settings| settings.networks);
    networks
        .and_then(|networks| networks.get(network)?.ip_address.clone())
        .unwrap_or_default()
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

async fn load(docker: &Docker, name: &str, command: &[&str], config: &Value) -> Result<()> {
    let exec = ExecConfig {
        attach_stdin: Some(true),
        attach_stdout: Some(true),
        attach_stderr: Some(true),
        cmd: Some(command.iter().map(|part| part.to_string()).collect()),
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
