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
    io::{AsyncWriteExt, DuplexStream, copy, duplex, split},
    time::{interval, sleep, timeout},
};
use tokio_util::{
    codec::{FramedRead, LinesCodec, LinesCodecError},
    io::{InspectReader, InspectWriter},
    task::AbortOnDropHandle,
};

use crate::{
    Body, Failure, Relay, Result,
    apps::Apps,
    claims::Claims,
    sockets::CLOSE_TIME,
    streams::{AnyStream, read_body, send_body},
    to_body,
};

const STREAM_WINDOW: u32 = 1024 * 1024;
const CONNECTION_WINDOW: u32 = i32::MAX as u32;
const BUFFER_SIZE: usize = 64 * 1024;
const LONGEST_CLAIMS: usize = 1024 * 1024;
const LARGEST_CERTIFICATE: usize = 64 * 1024;
const ANSWER_TIME: Duration = Duration::from_secs(10);

pub struct Tunnel {
    pub server_id: String,
    pub apps: Mutex<Arc<Apps>>,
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

impl Tunnel {
    pub fn open(&self, path: String) -> DuplexStream {
        let (visitor, server) = duplex(BUFFER_SIZE);
        let (from_visitor, mut to_visitor) = split(server);
        let sender = self.sender.clone();
        tokio::spawn(async move {
            let body = send_body(from_visitor);
            let response = send(&sender, Method::POST, &path, body).await?;
            copy(&mut read_body(response.into_body()), &mut to_visitor).await?;
            to_visitor.shutdown().await?;
            Ok::<_, Failure>(())
        });
        visitor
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
        .keep_alive_interval(Duration::from_secs(15))
        .keep_alive_timeout(Duration::from_secs(10))
        .keep_alive_while_idle(true)
        .handshake(stream)
        .await?;
    let _connection = AbortOnDropHandle::new(tokio::spawn(connection));

    let asking = send(&sender, Method::GET, "/claims", to_body(""));
    let answer = timeout(ANSWER_TIME, asking).await??;
    let codec = LinesCodec::new_with_max_length(LONGEST_CLAIMS);
    let mut signed = FramedRead::new(read_body(answer.into_body()), codec);
    let first = timeout(ANSWER_TIME, signed.next()).await?;
    let first = first.ok_or("It claimed nothing")??;
    let claims = relay.secret.read_claims(&first)?;
    let tunnel = Arc::new(Tunnel {
        server_id: claims.server_id.clone(),
        apps: Mutex::default(),
        sender,
    });
    let ended = follow(&relay, &tunnel, claims, signed, &bytes).await;
    relay.registry.release(&tunnel);
    relay.traffic.add(&tunnel.server_id, take(&bytes));
    ended
}

fn take(bytes: &AtomicU64) -> u64 {
    bytes.swap(0, Ordering::Relaxed)
}

fn accept_claims(relay: &Relay, tunnel: &Arc<Tunnel>, claims: Claims) -> Result<()> {
    if claims.server_id != tunnel.server_id {
        return Err("It turned into another server".into());
    }
    *tunnel.apps.lock() = Arc::default();
    for claim in &claims.names {
        let is_new = relay
            .registry
            .get(&claim.name)
            .is_none_or(|owner| !Arc::ptr_eq(&owner, tunnel));
        if is_new {
            relay.certificates.share(&claim.name, tunnel);
        }
    }
    relay.registry.claim(tunnel, claims.names);
    Ok(())
}

async fn follow(
    relay: &Relay,
    tunnel: &Arc<Tunnel>,
    claims: Claims,
    mut signed: impl TryStream<Ok = String, Error = LinesCodecError> + Unpin,
    bytes: &AtomicU64,
) -> Result<()> {
    accept_claims(relay, tunnel, claims)?;
    let mut counting = interval(Duration::from_secs(15));
    let mut is_leaving = false;
    loop {
        tokio::select! {
            next = signed.try_next() => {
                let next = next?.ok_or("It disconnected")?;
                accept_claims(relay, tunnel, relay.secret.read_claims(&next)?)?;
            }
            _ = counting.tick() => {
                tunnel.apps.lock().close_unused();
                relay.traffic.add(&tunnel.server_id, take(bytes));
                if !relay.traffic.has_left(&tunnel.server_id) {
                    return Err("It used all its traffic for the month".into());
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
