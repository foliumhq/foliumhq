use std::{collections::HashMap, sync::Arc, time::Duration};

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use tokio::{fs, time::sleep};

use crate::{Relay, Result};

const PATH: &str = "data/traffic.json";
const NEXT_PATH: &str = "data/traffic.next.json";
const BYTES_IN_GB: f64 = 1_000_000_000.0;

#[derive(Clone, Default, Serialize, Deserialize)]
struct Totals {
    month: String,
    bytes: HashMap<String, u64>,
}

impl Totals {
    fn add(&mut self, month: String, server_id: &str, bytes: u64) {
        if self.month != month {
            *self = Self {
                month,
                bytes: HashMap::new(),
            };
        }
        *self.bytes.entry(server_id.into()).or_default() += bytes;
    }
}

pub struct Traffic {
    totals: Mutex<Totals>,
    monthly_gb: Option<f64>,
}

fn get_month() -> String {
    let now = OffsetDateTime::now_utc();
    format!("{}-{:02}", now.year(), u8::from(now.month()))
}

impl Traffic {
    pub async fn load(monthly_gb: Option<f64>) -> Result<Self> {
        fs::create_dir_all("data").await?;
        let saved = fs::read(PATH).await.ok();
        let totals = saved.and_then(|totals| serde_json::from_slice(&totals).ok());
        Ok(Self {
            totals: Mutex::new(totals.unwrap_or_default()),
            monthly_gb,
        })
    }

    pub fn add(&self, server_id: &str, bytes: u64) {
        self.totals.lock().add(get_month(), server_id, bytes);
    }

    pub fn has_left(&self, server_id: &str) -> bool {
        let Some(monthly_gb) = self.monthly_gb else {
            return true;
        };
        let totals = self.totals.lock();
        let used = totals.bytes.get(server_id).copied().unwrap_or_default();
        totals.month != get_month() || (used as f64) < monthly_gb * BYTES_IN_GB
    }

    async fn save(&self) -> Result<()> {
        let totals = serde_json::to_vec(&*self.totals.lock())?;
        fs::write(NEXT_PATH, totals).await?;
        fs::rename(NEXT_PATH, PATH).await?;
        Ok(())
    }
}

pub async fn keep_saved(relay: Arc<Relay>) {
    while !relay.draining.is_cancelled() {
        if let Err(error) = relay.traffic.save().await {
            eprintln!("Couldn’t save the traffic: {error}");
        }
        sleep(Duration::from_secs(15)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::Totals;

    #[test]
    fn traffic_starts_over_every_month() {
        let mut totals = Totals::default();
        totals.add("2026-12".into(), "home", 100);
        totals.add("2026-12".into(), "home", 50);
        assert_eq!(totals.bytes.get("home"), Some(&150));
        totals.add("2027-01".into(), "home", 30);
        assert_eq!(totals.bytes.get("home"), Some(&30));
    }
}
