use std::{
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};

use bytes::Bytes;
use futures_util::{StreamExt, TryStream, TryStreamExt};
use http_body_util::{BodyExt, Limited};
use hyper::{Method, Request, Response, StatusCode, body::Incoming, client::conn::http2};
use hyper_util::rt::{TokioExecutor, TokioIo, TokioTimer};
use parking_lot::Mutex;
use tokio::{
    io::{AsyncWrite, AsyncWriteExt, DuplexStream, duplex, split},
    time::{interval, sleep, timeout},
};
use tokio_util::{
    codec::{FramedRead, LinesCodec, LinesCodecError},
    io::{InspectReader, InspectWriter},
    sync::CancellationToken,
    task::AbortOnDropHandle,
};

use crate::{
    Body, Relay, Result,
    apps::Apps,
    sockets::CLOSE_TIME,
    streams::{AnyStream, BUFFER_SIZE, read_body, send_body},
    to_body,
};

const STREAM_WINDOW: u32 = 256 * 1024;
const CONNECTION_WINDOW: u32 = i32::MAX as u32;
const LONGEST_TOKEN: usize = 1024;
const LARGEST_CERTIFICATE: usize = 64 * 1024;
const ANSWER_TIME: Duration = Duration::from_secs(10);

pub struct Tunnel {
    pub server_id: String,
    pub apps: Mutex<Arc<Apps>>,
    streams: Mutex<CancellationToken>,
    sender: http2::SendRequest<Body>,
}

async fn send(
    sender: &http2::SendRequest<Body>,
    method: Method,
    path: &str,
    body: Body,
) -> Result<Response<Incoming>> {
    let request = Request::builder()
        .method(method)
        .uri(format!("http://server{path}"))
        .body(body)?;
    let response = sender.clone().send_request(request).await?;
    match response.status() {
        StatusCode::OK => Ok(response),
        status => Err(format!("The server answered {path} with a {status}").into()),
    }
}

async fn deliver(
    relay: &Relay,
    body: Incoming,
    visitor: &mut (impl AsyncWrite + Unpin),
) -> Result<()> {
    let mut chunks = body.into_data_stream();
    while let Some(chunk) = chunks.try_next().await? {
        tokio::select! {
            biased;
            written = visitor.write_all(&chunk) => written?,
            () = relay.memory.lose_patience() => return Err("The visitor stopped reading".into()),
        }
    }
    visitor.shutdown().await?;
    Ok(())
}

impl Tunnel {
    pub fn open(&self, relay: &Arc<Relay>, path: String) -> DuplexStream {
        let (visitor, server) = duplex(BUFFER_SIZE);
        let (from_visitor, mut to_visitor) = split(server);
        let (relay, sender) = (relay.clone(), self.sender.clone());
        let cut = self.streams.lock().child_token();
        tokio::spawn(async move {
            let exchanging = async {
                let body = send_body(from_visitor, cut.clone());
                let response = send(&sender, Method::POST, &path, body).await?;
                deliver(&relay, response.into_body(), &mut to_visitor).await
            };
            if !matches!(cut.run_until_cancelled(exchanging).await, Some(Ok(()))) {
                cut.cancel();
            }
        });
        visitor
    }

    fn cut_streams(&self) {
        let mut streams = self.streams.lock();
        streams.cancel();
        *streams = CancellationToken::new();
    }

    pub async fn load_certificate(&self, name: &str) -> Result<Bytes> {
        let path = format!("/certificates/{name}");
        let loading = async {
            let response = send(&self.sender, Method::GET, &path, to_body("")).await?;
            let body = Limited::new(response.into_body(), LARGEST_CERTIFICATE);
            Ok(body.collect().await?.to_bytes())
        };
        timeout(ANSWER_TIME, loading).await?
    }

    pub async fn save_certificate(&self, name: &str, sealed: Vec<u8>) -> Result<()> {
        let path = format!("/certificates/{name}");
        let saving = send(&self.sender, Method::PUT, &path, to_body(sealed));
        timeout(ANSWER_TIME, saving).await??;
        Ok(())
    }
}

fn count_bytes(stream: AnyStream, bytes: &Arc<AtomicU64>) -> AnyStream {
    let (reader, writer) = split(stream);
    let (received, sent) = (bytes.clone(), bytes.clone());
    let reader = InspectReader::new(reader, move |data| {
        received.fetch_add(data.len() as u64, Ordering::Relaxed);
    });
    let writer = InspectWriter::new(writer, move |data| {
        sent.fetch_add(data.len() as u64, Ordering::Relaxed);
    });
    Box::pin(tokio::io::join(reader, writer))
}

pub async fn serve(relay: Arc<Relay>, stream: AnyStream) -> Result<()> {
    let bytes = Arc::new(AtomicU64::new(0));
    let stream = TokioIo::new(count_bytes(stream, &bytes));
    let (sender, connection) = http2::Builder::new(TokioExecutor::new())
        .timer(TokioTimer::new())
        .initial_stream_window_size(STREAM_WINDOW)
        .initial_connection_window_size(CONNECTION_WINDOW)
        .max_send_buf_size(BUFFER_SIZE)
        .keep_alive_interval(Duration::from_secs(15))
        .keep_alive_timeout(Duration::from_secs(10))
        .keep_alive_while_idle(true)
        .handshake(stream)
        .await?;
    let _connection = AbortOnDropHandle::new(tokio::spawn(connection));

    let asking = send(&sender, Method::GET, "/identity", to_body(""));
    let answer = timeout(ANSWER_TIME, asking).await??;
    let codec = LinesCodec::new_with_max_length(LONGEST_TOKEN);
    let mut changes = FramedRead::new(read_body(answer.into_body()), codec);
    let token = timeout(ANSWER_TIME, changes.next()).await?;
    let token = token.ok_or("It didn’t say which server it is")??;
    let tunnel = Arc::new(Tunnel {
        server_id: relay.secret.read_server_id(&token)?,
        apps: Mutex::default(),
        streams: Mutex::default(),
        sender,
    });
    for name in relay.routes.connect(&tunnel.server_id, &tunnel) {
        relay.certificates.share(&name, &tunnel);
    }
    let ended = follow(&relay, &tunnel, changes, &bytes).await;
    relay.routes.disconnect(&tunnel.server_id, &tunnel);
    relay.traffic.add(&tunnel.server_id, take(&bytes));
    ended
}

fn take(bytes: &AtomicU64) -> u64 {
    bytes.swap(0, Ordering::Relaxed)
}

async fn follow(
    relay: &Relay,
    tunnel: &Tunnel,
    mut changes: impl TryStream<Ok = String, Error = LinesCodecError> + Unpin,
    bytes: &AtomicU64,
) -> Result<()> {
    let mut counting = interval(Duration::from_secs(15));
    let mut is_leaving = false;
    loop {
        tokio::select! {
            change = changes.try_next() => {
                change?.ok_or("It disconnected")?;
                *tunnel.apps.lock() = Arc::default();
            }
            _ = counting.tick() => {
                tunnel.apps.lock().close_unused();
                relay.traffic.add(&tunnel.server_id, take(bytes));
                if !relay.traffic.has_left(&tunnel.server_id) {
                    tunnel.cut_streams();
                }
            }
            _ = relay.draining.cancelled(), if !is_leaving => {
                is_leaving = true;
                sleep(CLOSE_TIME * 2).await;
                let leaving = send(&tunnel.sender, Method::POST, "/leave", to_body(""));
                timeout(ANSWER_TIME, leaving).await??;
            }
        }
    }
}
