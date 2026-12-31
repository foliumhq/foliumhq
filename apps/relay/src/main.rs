mod apps;
mod certificates;
mod claims;
mod plain_http;
mod ports;
mod registry;
mod requests;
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
use tokio::signal::unix::{SignalKind, signal};
use tokio_rustls::TlsAcceptor;
use tokio_util::{sync::CancellationToken, task::TaskTracker};

use crate::{
    certificates::Certificates, claims::Secret, registry::Registry, sockets::listen,
    traffic::Traffic, tunnel::Tunnel,
};

type Failure = Box<dyn Error + Send + Sync>;
type Result<T, E = Failure> = std::result::Result<T, E>;
type Body = BoxBody<Bytes, Failure>;

const LETS_ENCRYPT: &str = "https://acme-v02.api.letsencrypt.org/directory";

pub struct Relay {
    secret: Secret,
    registry: Registry<Tunnel>,
    certificates: Arc<Certificates>,
    traffic: Traffic,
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

    let certificates = Arc::new(Certificates::new(&secret, directory)?);
    let relay = Arc::new(Relay {
        tunnel_tls: tls::accept_tunnels(&secret)?,
        visitor_tls: tls::accept_visitors(certificates.clone())?,
        secret,
        registry: Registry::default(),
        certificates,
        traffic: Traffic::load(monthly_gb).await?,
        draining: CancellationToken::new(),
        visits: TaskTracker::new(),
    });

    let (http, https) = (listen(80)?, listen(443)?);
    tokio::spawn(plain_http::serve(relay.clone(), http));
    tokio::spawn(visitors::serve(relay.clone(), https));
    let ports = tokio::spawn(ports::keep_open(relay.clone()));
    tokio::spawn(traffic::keep_saved(relay.clone()));

    signal(SignalKind::terminate())?.recv().await;
    println!("Finishing the open connections");
    relay.draining.cancel();
    ports.await?;
    relay.visits.close();
    relay.visits.wait().await;
    Ok(())
}
