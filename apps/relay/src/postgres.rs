use std::{fmt, net::IpAddr, sync::Arc, time::Duration};

use rustls::{
    server::{ClientHello, ResolvesServerCert},
    sign::CertifiedKey,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt, copy_bidirectional},
    net::{TcpListener, TcpStream},
    time::timeout,
};
use tokio_rustls::TlsAcceptor;

use crate::{
    Relay, Result,
    patient::Patient,
    ports::find_tunnel,
    sockets::accept,
    streams::{AnyStream, replay},
    tls,
    tunnel::Tunnel,
};

const HANDSHAKE_TIME: Duration = Duration::from_secs(10);
const TLS_RECORD: u8 = 0x16;
const CANCEL: u32 = 80_877_102;
const WANTS_TLS: u32 = 80_877_103;
const WANTS_KERBEROS: u32 = 80_877_104;
const NEEDS_TLS: &[u8] =
    b"SFATAL\0VFATAL\0C28000\0MThis database needs TLS. Add sslmode=require to its URL\0\0";

struct HostCertificate(Arc<Relay>);

impl fmt::Debug for HostCertificate {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("HostCertificate")
    }
}

impl ResolvesServerCert for HostCertificate {
    fn resolve(&self, _: ClientHello<'_>) -> Option<Arc<CertifiedKey>> {
        self.0.certificates.get(&self.0.routes.get_host()?)
    }
}

async fn accept_tls(tls: &TlsAcceptor, stream: Patient) -> Result<AnyStream> {
    Ok(Box::pin(tls.accept(stream).await?))
}

async fn refuse_plain_text(mut stream: TcpStream) -> Result<AnyStream> {
    let length = u32::try_from(NEEDS_TLS.len() + 4)?;
    stream.write_all(b"E").await?;
    stream.write_all(&length.to_be_bytes()).await?;
    stream.write_all(NEEDS_TLS).await?;
    stream.shutdown().await?;
    Err("It didn’t use TLS".into())
}

async fn secure(relay: &Arc<Relay>, tls: &TlsAcceptor, mut stream: TcpStream) -> Result<AnyStream> {
    let mut first = [0];
    stream.peek(&mut first).await?;
    if first == [TLS_RECORD] {
        return accept_tls(tls, Patient::new(relay.clone(), stream)).await;
    }
    loop {
        let length = stream.read_u32().await?;
        let request = stream.read_u32().await?;
        match request {
            WANTS_KERBEROS => stream.write_all(b"N").await?,
            WANTS_TLS => {
                stream.write_all(b"S").await?;
                return accept_tls(tls, Patient::new(relay.clone(), stream)).await;
            }
            CANCEL => {
                let start = [length.to_be_bytes(), request.to_be_bytes()].concat();
                let stream = Patient::new(relay.clone(), stream);
                return Ok(Box::pin(replay(start, stream)));
            }
            _ => return refuse_plain_text(stream).await,
        }
    }
}

async fn lose_access(relay: &Relay, port: u16, visitor: IpAddr) {
    let mut changes = relay.routes.watch();
    while relay.routes.allows(port, visitor) {
        if changes.changed().await.is_err() {
            return;
        }
    }
}

async fn welcome(
    relay: Arc<Relay>,
    tls: TlsAcceptor,
    tunnel: Arc<Tunnel>,
    stream: TcpStream,
    (port, visitor): (u16, IpAddr),
) -> Result<()> {
    let serving = async {
        let host = relay.routes.get_host().ok_or("Folium gave it no name")?;
        let preparing = relay.certificates.prepare(&host, Some(tunnel.clone()));
        preparing.await?;
        let mut stream = timeout(HANDSHAKE_TIME, secure(&relay, &tls, stream)).await??;
        let mut app = tunnel.open(&relay, format!("/ports/tcp/{port}?visitor={visitor}"));
        copy_bidirectional(&mut stream, &mut app).await?;
        Ok(())
    };
    tokio::select! {
        served = serving => served,
        () = lose_access(&relay, port, visitor) => Ok(()),
    }
}

pub async fn serve(relay: Arc<Relay>, port: u16, listener: TcpListener) -> Result<()> {
    let name = format!("postgres:{port}");
    let host = relay.routes.get_host().ok_or("Folium gave it no name")?;
    let tls = tls::accept_databases(Arc::new(HostCertificate(relay.clone())))?;
    if let Some(tunnel) = relay.routes.get(&name) {
        let certificates = relay.certificates.clone();
        tokio::spawn(async move {
            if certificates
                .prepare(&host, Some(tunnel.clone()))
                .await
                .is_ok()
            {
                certificates.share(&host, &tunnel);
            }
        });
    }
    loop {
        let (stream, address) = accept(&listener).await;
        let visitor = address.ip();
        if !relay.routes.allows(port, visitor) {
            continue;
        }
        let Some(tunnel) = find_tunnel(&relay, &name) else {
            continue;
        };
        let Some(guest) = relay.connections.enter(visitor) else {
            continue;
        };
        let welcoming = welcome(relay.clone(), tls.clone(), tunnel, stream, (port, visitor));
        relay.visits.spawn(async move {
            let _guest = guest;
            welcoming.await
        });
    }
}
