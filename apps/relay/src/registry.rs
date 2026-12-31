use std::{
    collections::HashMap,
    sync::Arc,
    time::{Duration, Instant},
};

use parking_lot::Mutex;
use tokio::{sync::watch, time::timeout};

use crate::claims::Claim;

const RECONNECT_TIME: Duration = Duration::from_secs(10);

enum Owner<T> {
    Connected(Arc<T>),
    Disconnected(Instant),
    Gone,
}

struct Entry<T> {
    since: u64,
    owner: Owner<T>,
}

impl<T> Entry<T> {
    fn belongs_to(&self, tunnel: &Arc<T>) -> bool {
        matches!(&self.owner, Owner::Connected(owner) if Arc::ptr_eq(owner, tunnel))
    }
}

pub struct Registry<T> {
    entries: Mutex<HashMap<String, Entry<T>>>,
    changes: watch::Sender<()>,
    started_at: Instant,
}

impl<T> Default for Registry<T> {
    fn default() -> Self {
        Self {
            entries: Mutex::default(),
            changes: watch::Sender::default(),
            started_at: Instant::now(),
        }
    }
}

impl<T> Registry<T> {
    pub fn claim(&self, tunnel: &Arc<T>, claims: Vec<Claim>) {
        let mut entries = self.entries.lock();
        for (name, entry) in entries.iter_mut() {
            let is_claimed = claims.iter().any(|claim| claim.name == *name);
            if entry.belongs_to(tunnel) && !is_claimed {
                entry.owner = Owner::Gone;
            }
        }
        for Claim { name, since } in claims {
            if entries.get(&name).is_some_and(|entry| entry.since > since) {
                continue;
            }
            let owner = Owner::Connected(tunnel.clone());
            entries.insert(name, Entry { since, owner });
        }
        drop(entries);
        self.changes.send_replace(());
    }

    pub fn release(&self, tunnel: &Arc<T>) {
        let mut entries = self.entries.lock();
        for entry in entries.values_mut() {
            if entry.belongs_to(tunnel) {
                entry.owner = Owner::Disconnected(Instant::now());
            }
        }
        drop(entries);
        self.changes.send_replace(());
    }

    pub fn get(&self, name: &str) -> Option<Arc<T>> {
        match &self.entries.lock().get(name)?.owner {
            Owner::Connected(tunnel) => Some(tunnel.clone()),
            _ => None,
        }
    }

    fn get_missing_since(&self, name: &str) -> Option<Instant> {
        match self.entries.lock().get(name) {
            Some(entry) => match entry.owner {
                Owner::Disconnected(since) => Some(since),
                _ => None,
            },
            None => Some(self.started_at),
        }
    }

    pub async fn find(&self, name: &str) -> Option<Arc<T>> {
        let mut changes = self.changes.subscribe();
        loop {
            if let Some(tunnel) = self.get(name) {
                return Some(tunnel);
            }
            let missing_since = self.get_missing_since(name)?;
            let left = RECONNECT_TIME.checked_sub(missing_since.elapsed())?;
            timeout(left, changes.changed()).await.ok()?.ok()?;
        }
    }

    pub fn is_claimed(&self, name: &str) -> bool {
        let entries = self.entries.lock();
        let entry = entries.get(name);
        entry.is_some_and(|entry| !matches!(entry.owner, Owner::Gone))
    }

    pub fn list_connected(&self) -> Vec<String> {
        let entries = self.entries.lock();
        let connected = entries
            .iter()
            .filter(|(_, entry)| matches!(entry.owner, Owner::Connected(_)));
        connected.map(|(name, _)| name.clone()).collect()
    }

    pub fn watch(&self) -> watch::Receiver<()> {
        self.changes.subscribe()
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::Registry;
    use crate::claims::Claim;

    #[test]
    fn a_domain_that_moved_never_goes_back_to_its_old_server() {
        let registry = Registry::default();
        let (old, new) = (Arc::new("old"), Arc::new("new"));
        let claim = |since| {
            let name = "shop.com".into();
            vec![Claim { name, since }]
        };
        registry.claim(&old, claim(1));
        registry.claim(&new, claim(2));
        registry.claim(&old, claim(1));
        assert_eq!(registry.get("shop.com"), Some(new.clone()));

        registry.release(&new);
        registry.claim(&old, claim(1));
        assert_eq!(registry.get("shop.com"), None);
    }
}
