use std::{collections::HashMap, net::Ipv4Addr, sync::Arc, thread, time::Duration};

use hyper::{server::conn::http2, service::service_fn};
use hyper_util::rt::{TokioExecutor, TokioIo, TokioTimer};
use tokio::{
    net::TcpStream,
    runtime,
    sync::watch::Receiver,
    task::JoinSet,
    time::{sleep, timeout},
};
use tokio_util::{sync::CancellationToken, task::AbortOnDropHandle};

use crate::{
    Result,
    protocol::{ProtocolDesired, Relay},
    relay_key::expect_key,
    served::Served,
};

const STREAM_WINDOW: u32 = 256 * 1024;
const CONNECTION_WINDOW: u32 = i32::MAX as u32;
const SEND_BUFFER_SIZE: usize = 64 * 1024;
const CONNECT_TIME: Duration = Duration::from_secs(10);
const RETRY_TIME: Duration = Duration::from_secs(1);

type RelayId = (String, String);

pub fn start(state_dir: String, desired: Receiver<Option<ProtocolDesired>>) -> Result<()> {
    let runtime = runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;
    let _runtime = runtime.enter();
    let served = Arc::new(Served::new(&state_dir, desired.clone())?);
    thread::spawn(move || runtime.block_on(keep_open(served, desired)));
    Ok(())
}

fn list_relays(relay: &Relay) -> Vec<RelayId> {
    let addresses = relay.addresses.iter().cloned();
    addresses
        .map(|address| (address, relay.public_key.clone()))
        .collect()
}

async fn keep_open(served: Arc<Served>, mut desired: Receiver<Option<ProtocolDesired>>) {
    let mut opened: HashMap<RelayId, AbortOnDropHandle<()>> = HashMap::new();
    loop {
        let relay = desired.borrow_and_update().as_ref().and_then(|desired| {
            let relay = desired.relay.as_ref()?;
            let is_used = !relay.domains.is_empty() || !relay.ports.is_empty();
            Some((list_relays(relay), is_used))
        });
        let (relays, is_used) = relay.unwrap_or_default();
        opened.retain(|relay, _| relays.contains(relay));
        for relay in relays.into_iter().filter(|_| is_used) {
            opened.entry(relay.clone()).or_insert_with(|| {
                let connecting = tokio::spawn(keep_connected(served.clone(), relay));
                AbortOnDropHandle::new(connecting)
            });
        }
        if desired.changed().await.is_err() {
            return;
        }
    }
}

async fn keep_connected(served: Arc<Served>, relay: RelayId) {
    let mut tunnels = JoinSet::new();
    loop {
        let replaced = CancellationToken::new();
        let (served, relay, leaving) = (served.clone(), relay.clone(), replaced.clone());
        tunnels.spawn(async move {
            let Err(error) = connect(served, &relay, &leaving).await else {
                return;
            };
            if !leaving.is_cancelled() {
                eprintln!("Disconnected from the relay at {}: {error}", relay.0);
                sleep(RETRY_TIME).await;
                leaving.cancel();
            }
        });
        replaced.cancelled().await;
        while tunnels.try_join_next().is_some() {}
    }
}

fn read_hex(text: &str) -> Result<Vec<u8>> {
    let digits = text.as_bytes().chunks(2);
    digits
        .map(|pair| Ok(u8::from_str_radix(str::from_utf8(pair)?, 16)?))
        .collect()
}

async fn connect(
    served: Arc<Served>,
    (address, public_key): &RelayId,
    leaving: &CancellationToken,
) -> Result<()> {
    let address: Ipv4Addr = address.parse()?;
    let tls = expect_key(read_hex(public_key)?)?;
    let connecting = async {
        let stream = TcpStream::connect((address, 443)).await?;
        stream.set_nodelay(true)?;
        tls.connect(address.into(), stream).await
    };
    let stream = timeout(CONNECT_TIME, connecting).await??;
    let service = service_fn(|request| {
        let (served, leaving) = (served.clone(), leaving.clone());
        async move { served.answer(request, &leaving).await }
    });
    http2::Builder::new(TokioExecutor::new())
        .timer(TokioTimer::new())
        .initial_stream_window_size(STREAM_WINDOW)
        .initial_connection_window_size(CONNECTION_WINDOW)
        .max_send_buf_size(SEND_BUFFER_SIZE)
        .max_concurrent_streams(u32::MAX)
        .max_pending_accept_reset_streams(usize::MAX)
        .max_local_error_reset_streams(None)
        .keep_alive_interval(Duration::from_secs(15))
        .keep_alive_timeout(Duration::from_secs(10))
        .serve_connection(TokioIo::new(stream), service)
        .await?;
    Err("It hung up".into())
}
