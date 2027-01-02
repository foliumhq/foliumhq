use std::{
    alloc::System,
    fs,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

use cap::Cap;
use nix::sys::sysinfo::sysinfo;
use tokio::time::{Instant, interval, sleep};

use crate::{Relay, Result};

#[global_allocator]
static USED: Cap<System> = Cap::new(System, usize::MAX);

const CONTAINER_LIMIT: &str = "/sys/fs/cgroup/memory.max";
const SOCKETS_LIMIT: &str = "/proc/sys/net/ipv4/tcp_mem";
const SOCKETS_USED: &str = "/proc/net/sockstat";
const LONGEST_STALL: Duration = Duration::from_secs(60);
const LONGEST_CROWDED_STALL: Duration = Duration::from_secs(5);

pub struct Memory {
    total: usize,
    is_crowded: AtomicBool,
}

fn are_sockets_crowded() -> Option<bool> {
    let limits = fs::read_to_string(SOCKETS_LIMIT).ok()?;
    let limit: u64 = limits.split_whitespace().nth(1)?.parse().ok()?;
    let used = fs::read_to_string(SOCKETS_USED).ok()?;
    let used = used.lines().find(|line| line.starts_with("TCP:"))?;
    let used: u64 = used.split_whitespace().last()?.parse().ok()?;
    Some(used > limit)
}

impl Memory {
    pub fn new() -> Result<Self> {
        let machine = sysinfo()?.ram_total();
        let container = fs::read_to_string(CONTAINER_LIMIT).ok();
        let container = container.and_then(|limit| limit.trim().parse().ok());
        let total = container.map_or(machine, |limit: u64| limit.min(machine));
        Ok(Self {
            total: total.try_into()?,
            is_crowded: AtomicBool::new(false),
        })
    }

    pub fn is_full(&self) -> bool {
        USED.allocated() > self.total / 4 * 3
    }

    fn is_crowded(&self) -> bool {
        self.is_crowded.load(Ordering::Relaxed)
    }

    pub async fn lose_patience(&self) {
        let started = Instant::now();
        loop {
            sleep(Duration::from_secs(1)).await;
            let longest = match self.is_crowded() {
                true => LONGEST_CROWDED_STALL,
                false => LONGEST_STALL,
            };
            if started.elapsed() >= longest {
                return;
            }
        }
    }
}

pub async fn keep_measured(relay: Arc<Relay>) {
    let mut measuring = interval(Duration::from_millis(250));
    loop {
        measuring.tick().await;
        let is_crowded =
            USED.allocated() > relay.memory.total / 2 || are_sockets_crowded().unwrap_or_default();
        let was_crowded = relay.memory.is_crowded.swap(is_crowded, Ordering::Relaxed);
        if is_crowded && !was_crowded {
            eprintln!("Memory is running low, so stalled visitors are disconnected sooner");
        }
    }
}
