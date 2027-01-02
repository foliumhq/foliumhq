mod apps;
mod certificates;
mod folium;
mod guests;
mod memory;
mod patient;
mod plain_http;
mod ports;
mod postgres;
mod requests;
mod routes;
mod secret;
mod sockets;
mod streams;
mod tls;
mod traffic;
mod tunnel;
mod visitors;

use std::{env, error::Error, sync::Arc};

use bytes::Bytes;
use http_body_util::{BodyExt, Full, combinators::BoxBody};
use nix::sys::resource::{Resource, getrlimit, setrlimit};
use tokio::{
    fs,
    signal::unix::{SignalKind, signal},
    sync::Mutex,
};
use tokio_rustls::TlsAcceptor;
use tokio_util::{sync::CancellationToken, task::TaskTracker};

use crate::{
    certificates::Certificates, folium::Status, guests::Guests, memory::Memory, routes::Routes,
    secret::Secret, sockets::listen, traffic::Traffic, tunnel::Tunnel,
};

type Failure = Box<dyn Error + Send + Sync>;
type Result<T, E = Failure> = std::result::Result<T, E>;
type Body = BoxBody<Bytes, Failure>;

const CONNECTIONS_PER_VISITOR: usize = 1024;
const REQUESTS_PER_VISITOR: usize = 256;
const LETS_ENCRYPT: &str = "https://acme-v02.api.letsencrypt.org/directory";

pub struct Relay {
    secret: Secret,
    status: Mutex<Status>,
    routes: Routes<Tunnel>,
    certificates: Arc<Certificates>,
    traffic: Traffic,
    memory: Memory,
    connections: Guests,
    requests: Guests,
    tunnel_tls: TlsAcceptor,
    visitor_tls: TlsAcceptor,
    draining: CancellationToken,
    visits: TaskTracker,
}

fn to_body(text: impl Into<Bytes>) -> Body {
    Full::new(text.into())
        .map_err(|never| match never {})
        .boxed()
}

#[tokio::main]
async fn main() -> Result<()> {
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let (_, most_files) = getrlimit(Resource::RLIMIT_NOFILE)?;
    setrlimit(Resource::RLIMIT_NOFILE, most_files, most_files)?;
    let secret = Secret::new(&env::var("RELAY_SECRET")?);
    let monthly_gb = env::var("MONTHLY_GB").ok();
    let monthly_gb = monthly_gb.map(|value| value.parse()).transpose()?;
    let directory = env::var("ACME_DIRECTORY").unwrap_or(LETS_ENCRYPT.into());

    fs::create_dir_all("data").await?;
    let (table, status) = folium::load(&secret).await?;
    let certificates = Arc::new(Certificates::new(&secret, directory)?);
    let relay = Arc::new(Relay {
        tunnel_tls: tls::accept_tunnels(&secret)?,
        visitor_tls: tls::accept_visitors(certificates.clone())?,
        secret,
        status,
        routes: Routes::new(table),
        certificates,
        traffic: Traffic::load(monthly_gb).await,
        memory: Memory::new()?,
        connections: Guests::new(CONNECTIONS_PER_VISITOR),
        requests: Guests::new(REQUESTS_PER_VISITOR),
        draining: CancellationToken::new(),
        visits: TaskTracker::new(),
    });

    let (http, https) = (listen(80)?, listen(443)?);
    tokio::spawn(plain_http::serve(relay.clone(), http));
    tokio::spawn(visitors::serve(relay.clone(), https));
    let ports = tokio::spawn(ports::keep_open(relay.clone()));
    tokio::spawn(traffic::keep_saved(relay.clone()));
    tokio::spawn(memory::keep_measured(relay.clone()));

    signal(SignalKind::terminate())?.recv().await;
    println!("Finishing the open connections");
    relay.draining.cancel();
    ports.await?;
    relay.visits.close();
    relay.visits.wait().await;
    Ok(())
}
