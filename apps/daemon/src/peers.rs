use std::{
    collections::HashMap,
    fs::File,
    net::{IpAddr, SocketAddr, UdpSocket},
    path::Path,
    thread,
    time::{Duration, Instant, SystemTime},
};

use nix::sched::{CloneFlags, setns};
use tokio::{
    sync::watch::{Receiver, Sender},
    task::spawn_blocking,
    time::interval,
};
use wireguard_control::{
    Backend, Device, DeviceUpdate, InterfaceName, Key, PeerConfigBuilder, PeerInfo,
};

use crate::{
    Result,
    link::{LINK, LISTEN_PORT, NAMESPACE},
    protocol::{Peer, ProtocolDesired, Report},
};

const CHECK_EVERY: Duration = Duration::from_secs(5);
const LONGEST_SILENCE: Duration = Duration::from_secs(20);
const LONGEST_SESSION: Duration = Duration::from_secs(180);
const LONGEST_ATTEMPT: Duration = Duration::from_secs(105);
const CHECKS_PER_ENDPOINT: usize = 2;
const CHECKS_BEFORE_REST: usize = 6;
const CHECKS_PER_ROUND: usize = 14;
const DISCARD_PORT: u16 = 9;

#[derive(Clone)]
struct Connection {
    received: u64,
    heard_at: Option<Instant>,
    silent_since: Instant,
    checks: usize,
}

impl Connection {
    fn new() -> Self {
        Self {
            received: 0,
            heard_at: None,
            silent_since: Instant::now(),
            checks: 0,
        }
    }

    fn is_connected(&self) -> bool {
        self.heard_at
            .is_some_and(|heard_at| heard_at.elapsed() < LONGEST_SILENCE)
    }

    fn has_failed(&self) -> bool {
        !self.is_connected() && self.silent_since.elapsed() > LONGEST_ATTEMPT
    }

    fn hear(&mut self, received: u64) {
        if received != self.received {
            self.received = received;
            self.heard_at = Some(Instant::now());
            self.silent_since = Instant::now();
            self.checks = 0;
        }
    }

    fn is_resting(&self) -> bool {
        !self.is_connected() && self.checks % CHECKS_PER_ROUND >= CHECKS_BEFORE_REST
    }

    fn pick_endpoint(&self, peer: &Peer) -> Option<SocketAddr> {
        if self.is_resting() {
            return None;
        }
        let Some(endpoints) = &peer.endpoints else {
            let address: IpAddr = peer.endpoint.as_ref()?.parse().ok()?;
            return Some((address, LISTEN_PORT).into());
        };
        let turn = self.checks / CHECKS_PER_ENDPOINT;
        let endpoint = endpoints.get(turn % endpoints.len().max(1))?;
        endpoint.parse().ok()
    }
}

type Connections = HashMap<String, Connection>;

fn has_handshake(known: &PeerInfo) -> bool {
    let oldest = SystemTime::now() - LONGEST_SESSION;
    let handshake = known.stats.last_handshake_time;
    handshake.is_some_and(|time| time > oldest)
}

fn check(peers: &[Peer], mut connections: Connections) -> Result<Connections> {
    let link: InterfaceName = LINK.parse()?;
    let device = Device::get(&link, Backend::Kernel)?;
    let probe = UdpSocket::bind("0.0.0.0:0")?;
    let mut update = DeviceUpdate::new();
    connections.retain(|key, _| peers.iter().any(|peer| peer.public_key == *key));
    for known in &device.peers {
        let key = known.config.public_key.to_base64();
        if !peers.iter().any(|peer| peer.public_key == key) {
            update = update.remove_peer_by_key(&known.config.public_key);
        }
    }
    for peer in peers {
        let (Ok(key), Ok(address)) = (
            Key::from_base64(&peer.public_key),
            peer.address.parse::<IpAddr>(),
        ) else {
            eprintln!("Couldn’t read how to connect to {}", peer.address);
            continue;
        };
        let known = device
            .peers
            .iter()
            .find(|known| known.config.public_key == key);
        let connection = connections
            .entry(peer.public_key.clone())
            .or_insert_with(Connection::new);
        if let Some(known) = known.filter(|known| has_handshake(known)) {
            connection.hear(known.stats.rx_bytes);
        }
        let has_endpoint = known.is_some_and(|known| known.config.endpoint.is_some());
        if connection.is_resting() && has_endpoint {
            DeviceUpdate::new()
                .remove_peer_by_key(&key)
                .apply(&link, Backend::Kernel)?;
        }
        if !connection.is_connected() {
            let config = PeerConfigBuilder::new(&key)
                .replace_allowed_ips()
                .add_allowed_ip(address, 32)
                .set_persistent_keepalive_interval(25);
            update = update.add_peer(match connection.pick_endpoint(peer) {
                Some(endpoint) => config.set_endpoint(endpoint),
                None => config,
            });
        }
        if !connection.is_connected() {
            connection.checks += 1;
        }
    }
    update.apply(&link, Backend::Kernel)?;
    for peer in peers {
        let _ = probe.send_to(&[0], (peer.address.as_str(), DISCARD_PORT));
    }
    Ok(connections)
}

fn check_in_namespace(peers: Vec<Peer>, connections: Connections) -> Result<Connections> {
    let Ok(namespace) = File::open(Path::new("/run/netns").join(NAMESPACE)) else {
        return Ok(Connections::new());
    };
    let checking = thread::spawn(move || {
        setns(namespace, CloneFlags::CLONE_NEWNET)?;
        check(&peers, connections)
    });
    checking
        .join()
        .map_err(|_| "Checking the other servers crashed")?
}

fn list_keys(connections: &Connections, is_listed: impl Fn(&Connection) -> bool) -> Vec<String> {
    let listed = connections
        .iter()
        .filter(|(_, connection)| is_listed(connection));
    let mut keys: Vec<String> = listed.map(|(key, _)| key.clone()).collect();
    keys.sort();
    keys
}

pub async fn keep_connected(
    desired: Receiver<Option<ProtocolDesired>>,
    latest: Sender<Option<Report>>,
) {
    let mut connections = Connections::new();
    let mut every = interval(CHECK_EVERY);
    loop {
        every.tick().await;
        let Some(mesh) = desired
            .borrow()
            .as_ref()
            .map(|desired| desired.mesh.clone())
        else {
            continue;
        };
        let peers = mesh.peers;
        let previous = connections.clone();
        match spawn_blocking(move || check_in_namespace(peers, previous)).await {
            Ok(Ok(checked)) => connections = checked,
            Ok(Err(error)) => eprintln!("Couldn’t check the other servers: {error}"),
            Err(error) => eprintln!("Couldn’t check the other servers: {error}"),
        }
        let knows_links = mesh.discovery.is_some();
        let report = knows_links.then(|| Report::Links {
            connected: list_keys(&connections, Connection::is_connected),
            failed: list_keys(&connections, Connection::has_failed),
        });
        latest.send_if_modified(|latest| {
            let is_new = *latest != report;
            *latest = report;
            is_new
        });
    }
}
