use std::{
    collections::HashMap,
    fs::{self, File},
    iter::once,
    net::{Ipv4Addr, TcpStream},
    path::{Path, PathBuf},
    thread,
    time::Duration,
};

use bollard::{
    Docker,
    models::{
        EndpointIpamConfig, EndpointSettings, Ipam, IpamConfig, NetworkConnectRequest,
        NetworkCreateRequest, NetworkDisconnectRequest,
    },
    query_parameters::{EventsOptionsBuilder, ListNetworksOptionsBuilder},
};
use futures_util::{StreamExt, future::join_all};
use nix::sched::{CloneFlags, setns};
use tokio::{sync::watch::Receiver, task::spawn_blocking, time::sleep};
use wireguard_control::Key;

use crate::{
    Result,
    containers::{DEPLOYMENT_LABEL, get_network, list_labels},
    link,
    protocol::{Mesh, PrivateNetwork, ProtocolDesired, Workload},
    proxy::PUBLIC_PROXY,
    register::write_private,
};

const NETWORK_LABEL: &str = "folium.private";
const DOMAIN_MARK: &str = "# folium domain";

type Host = (String, Ipv4Addr);

pub struct Saved {
    pub key: Key,
    pub desired: Option<ProtocolDesired>,
}

impl Saved {
    pub fn load(state_dir: &str) -> Result<Self> {
        let path = Path::new(state_dir).join("mesh-key");
        let saved_key = fs::read_to_string(&path).ok();
        let key = match saved_key.and_then(|key| Key::from_base64(&key).ok()) {
            Some(key) => key,
            None => {
                let key = Key::generate_private();
                write_private(&path, &key.to_base64())?;
                key
            }
        };
        let desired = fs::read_to_string(get_desired_path(state_dir)).ok();
        let desired = desired.and_then(|text| serde_json::from_str(&text).ok());
        Ok(Self { key, desired })
    }
}

fn get_desired_path(state_dir: &str) -> PathBuf {
    Path::new(state_dir).join("desired.json")
}

pub async fn keep_saved(state_dir: String, mut desired: Receiver<Option<ProtocolDesired>>) {
    let path = get_desired_path(&state_dir);
    while desired.changed().await.is_ok() {
        let latest = desired.borrow_and_update().clone();
        let latest = latest.map(remove_secrets);
        if let Err(error) = save(&path, &latest) {
            eprintln!("Couldn’t save what Folium asked for: {error}");
        }
    }
}

fn remove_secrets(mut desired: ProtocolDesired) -> ProtocolDesired {
    desired.tunnel_token = None;
    for workload in &mut desired.workloads {
        workload.environment.clear();
        workload.command = None;
        if let Some(gateway) = &mut workload.gateway {
            gateway.environment.clear();
        }
    }
    for job in desired.jobs.iter_mut().flatten() {
        job.environment.clear();
    }
    desired
}

fn save(path: &Path, desired: &Option<ProtocolDesired>) -> Result<()> {
    let next = path.with_extension("next");
    write_private(&next, &serde_json::to_string(desired)?)?;
    fs::rename(next, path)?;
    Ok(())
}

pub fn find_network<'a>(mesh: &'a Mesh, workload: &Workload) -> Option<&'a PrivateNetwork> {
    let mut networks = mesh.networks.iter();
    networks.find(|network| network.project_id == workload.project_id)
}

pub fn get_extra_hosts(network: &PrivateNetwork) -> Vec<String> {
    let hosts = network.hosts.iter();
    hosts
        .map(|(name, address)| format!("{name}:{address}"))
        .collect()
}

fn get_name(network: &PrivateNetwork) -> String {
    format!("folium-private-{}", network.project_id)
}

pub async fn keep_applied(key: Key, mut desired: Receiver<Option<ProtocolDesired>>) {
    loop {
        if let Err(error) = watch(&key, &mut desired).await {
            eprintln!("Couldn’t connect this server to the others: {error}");
        }
        sleep(Duration::from_secs(5)).await;
    }
}

async fn watch(key: &Key, desired: &mut Receiver<Option<ProtocolDesired>>) -> Result<()> {
    let docker = Docker::connect_with_local_defaults()?;
    let filters = HashMap::from([("type", vec!["container"]), ("event", vec!["start"])]);
    let options = EventsOptionsBuilder::new().filters(&filters).build();
    let mut starts = docker.events(Some(options));
    loop {
        let latest = desired.borrow_and_update().clone();
        let domains = latest
            .as_ref()
            .and_then(|latest| latest.mesh.domains.as_ref());
        let has_domains = domains.is_some_and(|domains| !domains.is_empty());
        let wait = Duration::from_secs(if has_domains { 10 } else { 30 });
        if let Some(latest) = latest {
            apply(&docker, key, &latest).await?;
        }
        tokio::select! {
            changed = desired.changed() => changed?,
            start = starts.next() => {
                start.ok_or("Docker stopped reporting what starts")??;
            }
            _ = sleep(wait) => {}
        }
    }
}

async fn apply(docker: &Docker, key: &Key, desired: &ProtocolDesired) -> Result<()> {
    let mesh = &desired.mesh;
    if let Err(error) = remove_unwanted(docker, mesh).await {
        eprintln!("Couldn’t remove an old network: {error}");
    }
    if mesh.networks.is_empty() {
        spawn_blocking(link::remove).await??;
    } else {
        let mut networks = Vec::new();
        for network in &mesh.networks {
            match ensure_network(docker, network).await {
                Ok(()) => networks.push(network.clone()),
                Err(error) => eprintln!("Couldn’t create {}: {error}", get_name(network)),
            }
        }
        let key = key.clone();
        let mesh = Mesh {
            networks,
            ..mesh.clone()
        };
        spawn_blocking(move || link::apply(&mesh, &key)).await??;
    }

    let proxy_networks = connect_proxy(docker, mesh).await;
    let containers = list_labels(docker).await?;
    let connecting = containers.iter().map(async |(id, labels)| {
        let deployment_id = labels.get(DEPLOYMENT_LABEL);
        let mut workloads = desired.workloads.iter();
        let workload = workloads.find(|workload| Some(&workload.deployment_id) == deployment_id);
        let network = workload.and_then(|workload| find_network(mesh, workload));
        let address = workload.and_then(|workload| workload.private_address.as_ref());
        let domains = workload.map(|workload| find_domains(mesh, workload, &proxy_networks));
        let domains = domains.unwrap_or_default();
        if let Err(error) = connect(docker, id, network, address, domains).await {
            eprintln!("Couldn’t connect {id} to the other servers: {error}");
        }
    });
    join_all(connecting).await;
    Ok(())
}

async fn connect_proxy(docker: &Docker, mesh: &Mesh) -> HashMap<String, EndpointSettings> {
    if docker.inspect_container(PUBLIC_PROXY, None).await.is_err() {
        return HashMap::new();
    }
    for network in &mesh.networks {
        let Some(address) = &network.proxy_address else {
            continue;
        };
        if let Err(error) = join(docker, network, PUBLIC_PROXY, address).await {
            eprintln!("Couldn’t open domains to the other servers: {error}");
        }
    }
    let networks = get_networks(docker, PUBLIC_PROXY).await;
    networks.unwrap_or_default()
}

fn find_domains(
    mesh: &Mesh,
    workload: &Workload,
    proxy_networks: &HashMap<String, EndpointSettings>,
) -> Vec<Host> {
    let own_proxy = proxy_networks.get(&get_network(workload));
    let own_address = own_proxy.and_then(|endpoint| endpoint.ip_address.as_ref());
    let domains = mesh.domains.iter().flatten();
    domains
        .filter(|domain| domain.project_id == workload.project_id)
        .filter_map(|domain| {
            let address = domain.proxy_address.as_ref().or(own_address)?;
            Some((domain.name.clone(), address.parse().ok()?))
        })
        .collect()
}

async fn connect(
    docker: &Docker,
    id: &str,
    network: Option<&PrivateNetwork>,
    address: Option<&String>,
    domains: Vec<Host>,
) -> Result<()> {
    if let (Some(network), Some(address)) = (network, address) {
        join(docker, network, id, address).await?;
    }
    write_hosts(docker, id, network, address, domains).await
}

async fn remove_unwanted(docker: &Docker, mesh: &Mesh) -> Result<()> {
    let filters = HashMap::from([("label", vec![NETWORK_LABEL])]);
    let options = ListNetworksOptionsBuilder::new().filters(&filters).build();
    for existing in docker.list_networks(Some(options)).await? {
        let (Some(name), Some(labels)) = (existing.name, existing.labels) else {
            continue;
        };
        if mesh
            .networks
            .iter()
            .any(|network| get_name(network) == name)
        {
            continue;
        }
        let apps = list_labels(docker).await?.into_iter().map(|(id, _)| id);
        for id in apps.chain(once(PUBLIC_PROXY.into())) {
            let networks = get_networks(docker, &id).await;
            if !networks.is_ok_and(|networks| networks.contains_key(&name)) {
                continue;
            }
            let request = NetworkDisconnectRequest {
                container: id,
                force: Some(true),
            };
            docker.disconnect_network(&name, request).await?;
        }
        docker.remove_network(&name).await?;
        if let Some(number) = labels.get(NETWORK_LABEL) {
            let number = number.parse()?;
            spawn_blocking(move || link::remove_tunnel(number)).await??;
        }
    }
    Ok(())
}

async fn ensure_network(docker: &Docker, network: &PrivateNetwork) -> Result<()> {
    let name = get_name(network);
    if docker.inspect_network(&name, None).await.is_ok() {
        return Ok(());
    }
    let option = |key: &str, value: String| (format!("com.docker.network.{key}"), value);
    let request = NetworkCreateRequest {
        name: name.clone(),
        internal: Some(true),
        ipam: Some(Ipam {
            config: Some(vec![IpamConfig {
                subnet: Some(network.subnet.clone()),
                ..Default::default()
            }]),
            ..Default::default()
        }),
        labels: Some(HashMap::from([(
            NETWORK_LABEL.into(),
            network.number.to_string(),
        )])),
        options: Some(HashMap::from([
            option("bridge.name", link::get_bridge(network.number)),
            option("bridge.inhibit_ipv4", "true".into()),
            option("driver.mtu", link::MTU.into()),
        ])),
        ..Default::default()
    };
    if let Err(error) = docker.create_network(request).await {
        let created_meanwhile = docker.inspect_network(&name, None).await;
        created_meanwhile.map_err(|_| error)?;
    }
    Ok(())
}

async fn get_networks(docker: &Docker, id: &str) -> Result<HashMap<String, EndpointSettings>> {
    let container = docker.inspect_container(id, None).await?;
    let settings = container.network_settings.unwrap_or_default();
    Ok(settings.networks.unwrap_or_default())
}

pub async fn join(
    docker: &Docker,
    network: &PrivateNetwork,
    id: &str,
    address: &str,
) -> Result<()> {
    let name = get_name(network);
    if get_networks(docker, id).await?.contains_key(&name) {
        return Ok(());
    }
    ensure_network(docker, network).await?;
    let request = NetworkConnectRequest {
        container: id.into(),
        endpoint_config: Some(EndpointSettings {
            ipam_config: Some(EndpointIpamConfig {
                ipv4_address: Some(address.into()),
                ..Default::default()
            }),
            ..Default::default()
        }),
    };
    if let Err(error) = docker.connect_network(&name, request).await
        && !get_networks(docker, id).await?.contains_key(&name)
    {
        return Err(error.into());
    }
    Ok(())
}

async fn write_hosts(
    docker: &Docker,
    id: &str,
    network: Option<&PrivateNetwork>,
    own_address: Option<&String>,
    domains: Vec<Host>,
) -> Result<()> {
    let container = docker.inspect_container(id, None).await?;
    let state = container.state.unwrap_or_default();
    let is_running = state.running == Some(true);
    let (Some(path), Some(pid)) = (container.hosts_path.filter(|_| is_running), state.pid) else {
        return Ok(());
    };
    let domains = spawn_blocking(move || keep_reachable(pid, domains)).await??;
    let current = fs::read_to_string(&path)?;
    let is_other_app = |line: &&str| {
        let address = line.split_whitespace().next().unwrap_or_default();
        let is_private = address.parse().is_ok_and(is_private_address);
        let is_app = is_private && own_address.is_none_or(|own| own != address);
        is_app || line.ends_with(DOMAIN_MARK)
    };
    let mut lines: Vec<String> = current
        .lines()
        .filter(|line| !is_other_app(line))
        .map(String::from)
        .collect();
    let hosts = network.into_iter().flat_map(|network| &network.hosts);
    let apps = hosts.map(|(name, address)| format!("{address}\t{name}"));
    let domains = domains.iter();
    let domains = domains.map(|(name, address)| format!("{address}\t{name}\t{DOMAIN_MARK}"));
    let mut others: Vec<String> = apps.chain(domains).collect();
    others.sort();
    lines.extend(others);
    let next = lines.join("\n") + "\n";
    if next != current {
        fs::write(path, next)?;
    }
    Ok(())
}

fn keep_reachable(pid: i64, mut domains: Vec<Host>) -> Result<Vec<Host>> {
    if domains.is_empty() {
        return Ok(domains);
    }
    let checking = thread::spawn(move || -> Result<Vec<Host>> {
        let namespace = File::open(format!("/proc/{pid}/ns/net"))?;
        setns(namespace, CloneFlags::CLONE_NEWNET)?;
        let mut answers: HashMap<Ipv4Addr, bool> = HashMap::new();
        domains.retain(|(_, address)| {
            *answers.entry(*address).or_insert_with(|| {
                TcpStream::connect_timeout(&(*address, 443).into(), Duration::from_secs(2)).is_ok()
            })
        });
        Ok(domains)
    });
    let checked = checking.join();
    checked.map_err(|_| "Checking the domains crashed")?
}

fn is_private_address(address: Ipv4Addr) -> bool {
    let [first, second, ..] = address.octets();
    first == 10 && second >= 192
}
