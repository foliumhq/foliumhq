use std::{
    io::Read,
    time::{Duration, Instant},
};

use bollard::{Docker, body_stream, query_parameters::ImportImageOptions};
use futures_util::TryStreamExt;
use tokio::sync::mpsc;

use crate::Result;

const CHUNK_SIZE: usize = 256 * 1024;
const LOAD_TIMEOUT: Duration = Duration::from_secs(60 * 60);

fn to_megabytes(bytes: u64) -> i64 {
    bytes.div_ceil(1024 * 1024) as i64
}

#[derive(Clone)]
pub struct Folium {
    pub url: String,
    pub credential: String,
}

impl Folium {
    pub async fn load_image(
        &self,
        docker: &Docker,
        path: &str,
        on_progress: impl Fn(i64, i64) + Send + 'static,
    ) -> Result<()> {
        let url = format!("{}{path}", self.url);
        let authorization = format!("Bearer {}", self.credential);
        let (chunks, mut received) = mpsc::channel(16);

        let download = tokio::task::spawn_blocking(move || -> Result<()> {
            let mut response = ureq::get(url)
                .header("authorization", authorization)
                .config()
                .timeout_per_read(Some(Duration::from_secs(60)))
                .build()
                .call()?;
            let total = response.body().content_length().unwrap_or(0);
            let mut received = 0;
            let mut reported_at = Instant::now();
            let mut body = response.body_mut().as_reader();
            loop {
                let mut chunk = vec![0; CHUNK_SIZE];
                let length = body
                    .read(&mut chunk)
                    .map_err(|error| format!("The image stopped arriving from Folium: {error}"))?;
                received += length as u64;
                if length == 0 || reported_at.elapsed() >= Duration::from_secs(1) {
                    on_progress(to_megabytes(received), to_megabytes(total));
                    reported_at = Instant::now();
                }
                chunk.truncate(length);
                if length == 0 || chunks.blocking_send(chunk.into()).is_err() {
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
