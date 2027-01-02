use std::time::Duration;

use bollard::Docker;
use futures_util::{SinkExt, StreamExt};
use tokio::{
    sync::mpsc,
    task::{JoinSet, spawn_blocking},
    time::{Instant, interval, sleep},
};
use tokio_tungstenite::tungstenite::{Bytes, Message};

use crate::{
    Result,
    connection::connect,
    protocol::{FileReply, FileRequest, FileResult},
    volumes,
};

const PING_INTERVAL: Duration = Duration::from_secs(30);

async fn answer(
    docker: &Docker,
    FileRequest {
        id,
        service_id,
        action,
    }: FileRequest,
) -> FileReply {
    let answered: Result<FileResult> = async {
        let folder = volumes::find_folder(docker, &service_id).await?;
        Ok(spawn_blocking(move || volumes::answer(&folder, action)).await?)
    }
    .await;
    let result = answered.unwrap_or_else(|error| FileResult::Failed {
        error: error.to_string(),
    });
    FileReply { id, result }
}

async fn run(url: &str, credential: &str) -> Result<()> {
    let socket = connect(url, credential, "/api/daemon/files").await?;
    let (mut writer, mut reader) = socket.split();
    let docker = Docker::connect_with_local_defaults()?;
    let (replies, mut outbox) = mpsc::unbounded_channel();
    let mut tasks = JoinSet::new();
    let mut ping = interval(PING_INTERVAL);
    let mut heard_at = Instant::now();
    loop {
        tokio::select! {
            _ = ping.tick() => {
                if heard_at.elapsed() > PING_INTERVAL * 3 {
                    return Err("Folium stopped answering".into());
                }
                writer.send(Message::Ping(Bytes::new())).await?;
            }
            Some(reply) = outbox.recv() => {
                writer.send(Message::text(serde_json::to_string(&reply)?)).await?;
            }
            Some(_) = tasks.join_next() => {}
            message = reader.next() => {
                heard_at = Instant::now();
                let message = message.ok_or("Folium closed the connection")??;
                if let Message::Text(text) = message {
                    let request: FileRequest = serde_json::from_str(&text)?;
                    let (docker, replies) = (docker.clone(), replies.clone());
                    tasks.spawn(async move { replies.send(answer(&docker, request).await) });
                }
            }
        }
    }
}

pub async fn keep_answered(url: String, credential: String) {
    loop {
        if let Err(error) = run(&url, &credential).await {
            eprintln!("Can’t browse volumes from Folium: {error}");
        }
        sleep(Duration::from_secs(5)).await;
    }
}
