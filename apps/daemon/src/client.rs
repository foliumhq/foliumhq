use anyhow::{Result, bail, ensure};
use futures_util::{SinkExt, StreamExt};
use std::{collections::HashMap, time::Duration};
use tokio::{
    sync::watch,
    time::{sleep, timeout},
};
use tokio_tungstenite::{
    connect_async,
    tungstenite::{Message, client::IntoClientRequest},
};
use uuid::Uuid;

pub mod desired {
    typify::import_types!(schema = "schema/Deployment.json");
}
pub mod observed {
    typify::import_types!(schema = "schema/Report.json");
}

use desired::Deployment;
use observed::Report;
pub type Reports = HashMap<Uuid, Report>;

pub struct Client {
    url: String,
    token: String,
}

impl Client {
    pub fn new(base: &str, token: String) -> Result<Self> {
        let url = format!(
            "{}{}",
            base.trim_end_matches('/'),
            include_str!("../schema/daemon-path")
        );
        let request = url.as_str().into_client_request()?;
        ensure!(
            request.uri().scheme_str() == Some("wss")
                || (request.uri().scheme_str() == Some("ws")
                    && matches!(
                        request.uri().host(),
                        Some("localhost" | "127.0.0.1" | "[::1]")
                    )),
            "Use wss:// for remote servers"
        );
        ensure!(!token.is_empty(), "Missing daemon token");
        Ok(Self { url, token })
    }

    pub async fn watch_deployments(
        self,
        desired: watch::Sender<Vec<Deployment>>,
        mut reports: watch::Receiver<Reports>,
    ) {
        let mut delay = 1;
        loop {
            if let Err(error) = self.session(&desired, &mut reports, &mut delay).await {
                eprintln!("Disconnected: {error}");
            }
            sleep(Duration::from_secs(delay)).await;
            delay = (delay * 2).min(30);
        }
    }

    async fn session(
        &self,
        desired: &watch::Sender<Vec<Deployment>>,
        reports: &mut watch::Receiver<Reports>,
        delay: &mut u64,
    ) -> Result<()> {
        let mut request = self.url.as_str().into_client_request()?;
        request
            .headers_mut()
            .insert("Authorization", format!("Bearer {}", self.token).parse()?);
        let (mut socket, _) = timeout(Duration::from_secs(15), connect_async(request)).await??;
        *delay = 1;
        reports.mark_changed();
        let mut sent = HashMap::new();
        loop {
            tokio::select! {
                frame = socket.next() => match frame.transpose()? {
                    Some(Message::Text(text)) => {
                        desired.send_replace(serde_json::from_str(&text)?);
                    }
                    Some(Message::Ping(data)) => socket.send(Message::Pong(data)).await?,
                    None | Some(Message::Close(_)) => bail!("connection closed"),
                    _ => {}
                },
                result = reports.changed() => {
                    result?;
                    let snapshot = reports.borrow_and_update().clone();
                    for (id, report) in snapshot {
                        let frame = serde_json::to_string(&report)?;
                        if sent.get(&id) != Some(&frame) {
                            socket.send(Message::text(frame.clone())).await?;
                            sent.insert(id, frame);
                        }
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::desired::Deployment;
    use serde_json::json;

    #[test]
    fn rejects_unsafe_deployment_values_before_docker() {
        let mut spec = json!({"serviceId":"00000000-0000-4000-8000-000000000001","revision":"710e6409-fb47-489f-8194-0b41dc699219","image":"nginx:alpine","port":65535});
        assert!(serde_json::from_value::<Deployment>(spec.clone()).is_ok());
        for port in [0, 65536] {
            spec["port"] = json!(port);
            assert!(serde_json::from_value::<Deployment>(spec.clone()).is_err());
        }
        spec["port"] = json!(80);
        spec["image"] = json!("--privileged");
        assert!(serde_json::from_value::<Deployment>(spec).is_err());
    }
}
