use std::{
    io::{ErrorKind, Read},
    sync::{
        Arc, Weak,
        atomic::{AtomicU64, Ordering},
    },
    thread::sleep,
    time::{Duration, Instant},
};

use bollard::{Docker, body_stream, query_parameters::ImportImageOptions};
use futures_util::{StreamExt, TryStreamExt, stream};
use tokio::{
    sync::{Mutex, Semaphore, mpsc},
    task::{spawn, spawn_blocking},
    time::interval,
};
use ureq::{
    Agent, Body, ResponseExt,
    http::{Response, Uri},
};

use crate::Result;

const CONNECTIONS: usize = 8;
const PIECES_AHEAD: usize = 16;
const PIECE_SIZE: u64 = 4 * 1024 * 1024;
const READ_SIZE: u64 = 256 * 1024;
const READ_TIMEOUT: Duration = Duration::from_secs(5);
const LONGEST_SILENCE: Duration = Duration::from_secs(60);
const LOAD_TIMEOUT: Duration = Duration::from_secs(60 * 60);

fn to_megabytes(bytes: u64) -> i64 {
    bytes.div_ceil(1024 * 1024) as i64
}

fn keep_trying<T>(mut attempt: impl FnMut(&mut Instant) -> Result<T, ureq::Error>) -> Result<T> {
    let mut arrived_at = Instant::now();
    loop {
        let error = match attempt(&mut arrived_at) {
            Ok(value) => return Ok(value),
            Err(error) => error,
        };
        let is_final = matches!(
            error,
            ureq::Error::StatusCode(400..=499) | ureq::Error::Other(_)
        );
        if is_final || arrived_at.elapsed() >= LONGEST_SILENCE {
            return Err(format!("Couldn’t get the image from Folium: {error}").into());
        }
        sleep(Duration::from_secs(1));
    }
}

#[derive(Clone)]
struct Image {
    agent: Agent,
    url: String,
    authorization: Option<String>,
}

impl Image {
    fn request(&self, first: u64, last: u64) -> Result<(Response<Body>, u64), ureq::Error> {
        let mut request = self
            .agent
            .get(&self.url)
            .header("range", format!("bytes={first}-{last}"));
        if let Some(authorization) = &self.authorization {
            request = request.header("authorization", authorization);
        }
        let response = request.call()?;
        let size = response
            .headers()
            .get("content-range")
            .and_then(|range| range.to_str().ok())
            .and_then(|range| range.strip_prefix(&format!("bytes {first}-{last}/")))
            .and_then(|size| size.parse().ok())
            .ok_or_else(|| ureq::Error::Other("it didn’t send the part we asked for".into()))?;
        Ok((response, size))
    }

    fn locate(self) -> Result<(Self, u64)> {
        let (response, size) = keep_trying(|_| self.request(0, 0))?;
        let found_at = response.get_uri();
        if *found_at == self.url.parse::<Uri>()? {
            return Ok((self, size));
        }
        let image = Self {
            url: found_at.to_string(),
            authorization: None,
            ..self
        };
        Ok((image, size))
    }

    fn read_piece(&self, first: u64, last: u64, received: &Weak<AtomicU64>) -> Result<Vec<u8>> {
        let length = (last - first + 1) as usize;
        let mut piece = Vec::with_capacity(length);
        keep_trying(|arrived_at| {
            if piece.len() == length || received.strong_count() == 0 {
                return Ok(());
            }
            let (response, _) = self.request(first + piece.len() as u64, last)?;
            let mut body = response.into_body().into_reader();
            loop {
                let earlier = piece.len();
                let read = body.by_ref().take(READ_SIZE).read_to_end(&mut piece);
                let Some(received) = received.upgrade() else {
                    return Ok(());
                };
                if piece.len() > earlier {
                    *arrived_at = Instant::now();
                    received.fetch_add((piece.len() - earlier) as u64, Ordering::Relaxed);
                }
                if read? == 0 {
                    break;
                }
            }
            if piece.len() < length {
                return Err(ureq::Error::Io(ErrorKind::UnexpectedEof.into()));
            }
            Ok(())
        })?;
        Ok(piece)
    }
}

#[derive(Clone)]
pub struct Folium {
    pub url: String,
    pub credential: String,
    pub loading: Arc<Mutex<()>>,
}

impl Folium {
    pub async fn load_image(
        &self,
        docker: &Docker,
        path: &str,
        on_progress: impl Fn(i64, i64) + Send + 'static,
    ) -> Result<()> {
        let _turn = self.loading.lock().await;
        let image = Image {
            agent: Agent::config_builder()
                .timeout_per_read(Some(READ_TIMEOUT))
                .max_idle_connections_per_host(CONNECTIONS)
                .build()
                .into(),
            url: format!("{}{path}", self.url),
            authorization: Some(format!("Bearer {}", self.credential)),
        };
        let (pieces, mut arrived) = mpsc::channel(1);

        let download = async move {
            let (image, size) = spawn_blocking(move || image.locate()).await??;
            let received = Arc::new(AtomicU64::new(0));
            let connections = Arc::new(Semaphore::new(CONNECTIONS));
            let report = || {
                on_progress(
                    to_megabytes(received.load(Ordering::Relaxed)),
                    to_megabytes(size),
                )
            };
            let mut downloads = stream::iter((0..size).step_by(PIECE_SIZE as usize))
                .map(|first| {
                    let image = image.clone();
                    let received = Arc::downgrade(&received);
                    let connections = connections.clone();
                    let last = (first + PIECE_SIZE).min(size) - 1;
                    spawn(async move {
                        let _connection = connections.acquire().await?;
                        spawn_blocking(move || image.read_piece(first, last, &received)).await?
                    })
                })
                .buffered(PIECES_AHEAD);
            let mut every_second = interval(Duration::from_secs(1));
            loop {
                tokio::select! {
                    _ = every_second.tick() => report(),
                    piece = downloads.next() => {
                        let Some(piece) = piece else {
                            report();
                            return Ok(());
                        };
                        if pieces.send(piece??.into()).await.is_err() {
                            return Ok(());
                        }
                    }
                }
            }
        };
        let arriving = stream::poll_fn(move |context| arrived.poll_recv(context));
        let docker = docker.clone().with_timeout(LOAD_TIMEOUT);
        let load = docker
            .import_image(ImportImageOptions::default(), body_stream(arriving), None)
            .try_for_each(|_| async { Ok(()) });
        let (downloaded, loaded): (Result<()>, _) = tokio::join!(download, load);
        downloaded?;
        loaded?;
        Ok(())
    }
}
