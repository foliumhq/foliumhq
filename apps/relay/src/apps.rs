use std::{
    collections::HashMap,
    sync::Arc,
    time::{Duration, Instant},
};

use hyper::{
    Request, Response,
    body::Incoming,
    client::conn::http1::{Builder, SendRequest},
};
use hyper_util::rt::TokioIo;
use parking_lot::Mutex;

use crate::{Relay, Result, streams::BUFFER_SIZE, tunnel::Tunnel};

const LONGEST_IDLE: Duration = Duration::from_secs(1);

struct Idle {
    sender: SendRequest<Incoming>,
    since: Instant,
}

impl Idle {
    fn is_usable(&self) -> bool {
        self.sender.is_ready() && self.since.elapsed() < LONGEST_IDLE
    }
}

#[derive(Default)]
pub struct Apps {
    idle: Mutex<HashMap<String, Vec<Idle>>>,
}

impl Apps {
    pub fn close_unused(&self) {
        self.idle.lock().retain(|_, idle| {
            idle.retain(Idle::is_usable);
            !idle.is_empty()
        });
    }

    fn take(&self, domain: &str) -> Option<SendRequest<Incoming>> {
        let mut idle = self.idle.lock();
        let idle = idle.get_mut(domain)?;
        idle.retain(Idle::is_usable);
        Some(idle.pop()?.sender)
    }

    fn keep(self: &Arc<Self>, domain: &str, mut sender: SendRequest<Incoming>) {
        let (apps, domain) = (self.clone(), domain.to_string());
        tokio::spawn(async move {
            if sender.ready().await.is_ok() {
                let since = Instant::now();
                let mut idle = apps.idle.lock();
                let idle = idle.entry(domain).or_default();
                idle.push(Idle { sender, since });
            }
        });
    }

    pub async fn send(
        self: &Arc<Self>,
        relay: &Arc<Relay>,
        tunnel: &Arc<Tunnel>,
        domain: &str,
        mut request: Request<Incoming>,
    ) -> Result<Response<Incoming>> {
        while let Some(mut sender) = self.take(domain) {
            match sender.try_send_request(request).await {
                Ok(response) => {
                    self.keep(domain, sender);
                    return Ok(response);
                }
                Err(mut error) => match error.take_message() {
                    Some(unsent) => request = unsent,
                    None => return Err(error.into_error().into()),
                },
            }
        }
        let app = TokioIo::new(tunnel.open(relay, format!("/domains/{domain}")));
        let (mut sender, connection) = Builder::new()
            .max_buf_size(BUFFER_SIZE)
            .handshake(app)
            .await?;
        tokio::spawn(connection.with_upgrades());
        let response = sender.send_request(request).await?;
        self.keep(domain, sender);
        Ok(response)
    }
}
