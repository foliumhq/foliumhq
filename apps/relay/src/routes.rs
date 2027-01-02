use std::{
    collections::HashMap,
    net::{IpAddr, Ipv4Addr},
    sync::Arc,
    time::{Duration, Instant},
};

use parking_lot::Mutex;
use tokio::{sync::watch, time::timeout};

const RECONNECT_TIME: Duration = Duration::from_secs(10);

pub type Table = HashMap<String, String>;

fn is_in(range: &str, visitor: Ipv4Addr) -> Option<bool> {
    let (network, bits) = range.split_once('/').unwrap_or((range, "32"));
    let network: Ipv4Addr = network.parse().ok()?;
    let ignored = 32u32.checked_sub(bits.parse().ok()?)?;
    let differs = u64::from(network.to_bits() ^ visitor.to_bits()) >> ignored;
    Some(differs == 0)
}

enum Server<T> {
    Connected(Arc<T>),
    Disconnected(Instant),
}

struct State<T> {
    table: Option<Table>,
    loaded_at: Instant,
    servers: HashMap<String, Server<T>>,
}

impl<T> State<T> {
    fn get_server_id(&self, name: &str) -> Option<&String> {
        self.table.as_ref()?.get(name)
    }

    fn get(&self, name: &str) -> Option<Arc<T>> {
        match self.servers.get(self.get_server_id(name)?)? {
            Server::Connected(tunnel) => Some(tunnel.clone()),
            Server::Disconnected(_) => None,
        }
    }

    fn get_missing_since(&self, name: &str) -> Option<Instant> {
        if self.table.is_none() {
            return Some(Instant::now());
        }
        match self.servers.get(self.get_server_id(name)?) {
            Some(Server::Disconnected(since)) => Some(*since),
            _ => Some(self.loaded_at),
        }
    }
}

pub struct Routes<T> {
    state: Mutex<State<T>>,
    changes: watch::Sender<()>,
}

impl<T> Routes<T> {
    pub fn new(table: Option<Table>) -> Self {
        Self {
            state: Mutex::new(State {
                table,
                loaded_at: Instant::now(),
                servers: HashMap::new(),
            }),
            changes: watch::Sender::default(),
        }
    }

    pub fn replace(&self, table: Table) -> Vec<String> {
        let mut state = self.state.lock();
        if state.table.is_none() {
            state.loaded_at = Instant::now();
        }
        let moved = table.iter().filter(|(name, server_id)| {
            let earlier = state.get_server_id(name);
            earlier.is_some_and(|earlier| earlier != *server_id)
        });
        let moved = moved.map(|(name, _)| name.clone()).collect();
        state.table = Some(table);
        drop(state);
        self.changes.send_replace(());
        moved
    }

    pub fn connect(&self, server_id: &str, tunnel: &Arc<T>) -> Vec<String> {
        let mut state = self.state.lock();
        let connected = Server::Connected(tunnel.clone());
        state.servers.insert(server_id.into(), connected);
        let served = state.table.iter().flatten();
        let served = served.filter(|(_, owner)| *owner == server_id);
        let served = served.map(|(name, _)| name.clone()).collect();
        drop(state);
        self.changes.send_replace(());
        served
    }

    pub fn disconnect(&self, server_id: &str, tunnel: &Arc<T>) {
        let mut state = self.state.lock();
        if let Some(server) = state.servers.get_mut(server_id)
            && matches!(server, Server::Connected(current) if Arc::ptr_eq(current, tunnel))
        {
            *server = Server::Disconnected(Instant::now());
        }
        drop(state);
        self.changes.send_replace(());
    }

    pub fn get_host(&self) -> Option<String> {
        self.state.lock().get_server_id("host").cloned()
    }

    pub fn allows(&self, port: u16, visitor: IpAddr) -> bool {
        let state = self.state.lock();
        if state.get_server_id(&format!("postgres:{port}")).is_none() {
            return false;
        }
        let Some(ranges) = state.get_server_id(&format!("allowed:{port}")) else {
            return true;
        };
        let IpAddr::V4(visitor) = visitor else {
            return false;
        };
        let mut ranges = ranges.split(' ');
        ranges.any(|range| is_in(range, visitor).unwrap_or(false))
    }

    pub fn has(&self, name: &str) -> bool {
        self.state.lock().get_server_id(name).is_some()
    }

    pub fn get(&self, name: &str) -> Option<Arc<T>> {
        self.state.lock().get(name)
    }

    pub async fn find(&self, name: &str) -> Option<Arc<T>> {
        let mut changes = self.changes.subscribe();
        loop {
            let missing_since = {
                let state = self.state.lock();
                if let Some(tunnel) = state.get(name) {
                    return Some(tunnel);
                }
                state.get_missing_since(name)?
            };
            let left = RECONNECT_TIME.checked_sub(missing_since.elapsed())?;
            timeout(left, changes.changed()).await.ok()?.ok()?;
        }
    }

    pub fn list_ports(&self) -> Vec<String> {
        let state = self.state.lock();
        let names = state.table.iter().flat_map(|table| table.keys());
        let ports = names.filter(|name| name.contains(':') && state.get(name).is_some());
        ports.cloned().collect()
    }

    pub fn watch(&self) -> watch::Receiver<()> {
        self.changes.subscribe()
    }
}

#[cfg(test)]
mod tests {
    use std::{collections::HashMap, sync::Arc};

    use super::Routes;

    #[test]
    fn a_server_that_reconnected_stays_when_its_old_connection_ends() {
        let routes = Routes::new(Some(HashMap::from([("shop.com".into(), "home".into())])));
        let (old, new) = (Arc::new("old"), Arc::new("new"));
        routes.connect("home", &old);
        routes.connect("home", &new);
        routes.disconnect("home", &old);
        assert_eq!(routes.get("shop.com"), Some(new));
    }

    #[test]
    fn only_allowed_ips_reach_a_public_database() {
        let table = [
            ("postgres:20001", "home"),
            ("postgres:20002", "home"),
            ("allowed:20002", "203.0.113.7 198.51.100.0/24"),
            ("postgres:20003", "home"),
            ("allowed:20003", "nonsense 10.0.0.0/33"),
        ];
        let table = table.map(|(name, value)| (name.into(), value.into()));
        let routes: Routes<()> = Routes::new(Some(HashMap::from(table)));
        let allows = |port, ip: [u8; 4]| routes.allows(port, ip.into());
        assert!(allows(20001, [192, 0, 2, 1]));
        assert!(allows(20002, [203, 0, 113, 7]));
        assert!(allows(20002, [198, 51, 100, 200]));
        assert!(!allows(20002, [203, 0, 113, 8]));
        assert!(!allows(20003, [10, 0, 0, 1]));
        assert!(!allows(20004, [192, 0, 2, 1]));
    }
}
