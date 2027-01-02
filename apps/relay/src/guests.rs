use std::{collections::HashMap, net::IpAddr, sync::Arc};

use parking_lot::Mutex;

type Counts = Arc<Mutex<HashMap<IpAddr, usize>>>;

pub struct Guests {
    counts: Counts,
    most: usize,
}

pub struct Guest {
    counts: Counts,
    visitor: IpAddr,
}

impl Guests {
    pub fn new(most: usize) -> Self {
        Self {
            counts: Counts::default(),
            most,
        }
    }

    pub fn enter(&self, visitor: IpAddr) -> Option<Guest> {
        let mut counts = self.counts.lock();
        let count = counts.entry(visitor).or_default();
        if *count >= self.most {
            return None;
        }
        *count += 1;
        Some(Guest {
            counts: self.counts.clone(),
            visitor,
        })
    }
}

impl Drop for Guest {
    fn drop(&mut self) {
        let mut counts = self.counts.lock();
        if let Some(count) = counts.get_mut(&self.visitor) {
            *count -= 1;
            if *count == 0 {
                counts.remove(&self.visitor);
            }
        }
    }
}
