use std::{io::Read, time::Duration};

use bollard::{Docker, body_stream, query_parameters::ImportImageOptions};
use futures_util::TryStreamExt;
use tokio::sync::mpsc;

use crate::Result;

const CHUNK_SIZE: usize = 256 * 1024;
const LOAD_TIMEOUT: Duration = Duration::from_secs(60 * 60);

#[derive(Clone)]
pub struct Folium {
    pub url: String,
    pub credential: String,
}

impl Folium {
    pub async fn load_image(&self, docker: &Docker, path: &str) -> Result<()> {
        let url = format!("{}{path}", self.url);
        let authorization = format!("Bearer {}", self.credential);
        let (chunks, mut received) = mpsc::channel(16);

        let download = tokio::task::spawn_blocking(move || -> Result<()> {
            let mut response = ureq::get(url)
                .header("authorization", authorization)
                .call()?;
            let mut body = response.body_mut().as_reader();
            loop {
                let mut chunk = vec![0; CHUNK_SIZE];
                let length = body.read(&mut chunk)?;
                if length == 0 {
                    return Ok(());
                }
                chunk.truncate(length);
                if chunks.blocking_send(chunk.into()).is_err() {
                    return Ok(());
                }
            }
        });
        let stream = futures_util::stream::poll_fn(move |context| received.poll_recv(context));
        let loaded = docker
            .clone()
            .with_timeout(LOAD_TIMEOUT)
            .import_image(ImportImageOptions::default(), body_stream(stream), None)
            .try_for_each(|_| async { Ok(()) })
            .await;
        download.await??;
        loaded?;
        Ok(())
    }
}
