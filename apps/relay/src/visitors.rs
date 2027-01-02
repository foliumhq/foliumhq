use std::{io::Cursor, net::SocketAddr, sync::Arc, time::Duration};

use rustls::server::Acceptor;
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWrite, join, split},
    net::{TcpListener, TcpStream},
    time::timeout,
};
use tokio_rustls::TlsAcceptor;

use crate::{
    Relay, Result, patient::Patient, requests, sockets::accept_until, streams::AnyStream,
    tls::TUNNEL_PROTOCOL, tunnel,
};

const HANDSHAKE_TIME: Duration = Duration::from_secs(10);
const LONGEST_HELLO: usize = 64 * 1024;

enum Caller {
    Tunnel,
    Visitor { domain: String },
}

async fn read_hello(stream: &mut TcpStream) -> Result<(Vec<u8>, Caller)> {
    let mut hello = Vec::with_capacity(2048);
    let mut acceptor = Acceptor::default();
    while hello.len() < LONGEST_HELLO {
        let start = hello.len();
        if stream.read_buf(&mut hello).await? == 0 {
            return Err("It hung up".into());
        }
        let mut unread = &hello[start..];
        while !unread.is_empty() {
            acceptor.read_tls(&mut unread)?;
        }
        let accepted = acceptor.accept().map_err(|(error, _)| error)?;
        let Some(accepted) = accepted else {
            continue;
        };
        let details = accepted.client_hello();
        let mut protocols = details.alpn().into_iter().flatten();
        if protocols.any(|protocol| protocol == TUNNEL_PROTOCOL) {
            return Ok((hello, Caller::Tunnel));
        }
        let domain = details.server_name().ok_or("It named no domain")?;
        let domain = domain.to_ascii_lowercase();
        return Ok((hello, Caller::Visitor { domain }));
    }
    Err("It introduced itself for too long".into())
}

async fn accept_tls<S: AsyncRead + AsyncWrite + Send + Unpin + 'static>(
    acceptor: &TlsAcceptor,
    stream: S,
) -> Result<AnyStream> {
    let accepted = timeout(HANDSHAKE_TIME, acceptor.accept(stream)).await??;
    Ok(Box::pin(accepted))
}

async fn welcome_visitor(
    relay: Arc<Relay>,
    stream: TcpStream,
    hello: Vec<u8>,
    visitor: SocketAddr,
    domain: String,
) -> Result<()> {
    let tunnel = relay.routes.find(&domain).await;
    if !relay.routes.has(&domain) {
        return Err("No server serves that domain".into());
    }
    relay.certificates.prepare(&domain, tunnel).await?;
    let stream = Patient::new(relay.clone(), stream);
    let stream = accept_tls(&relay.visitor_tls, replay(hello, stream)).await?;
    requests::serve(relay, stream, domain, visitor.ip()).await;
    Ok(())
}

fn replay<S: AsyncRead + AsyncWrite + Send + Unpin + 'static>(
    hello: Vec<u8>,
    stream: S,
) -> impl AsyncRead + AsyncWrite + Send + Unpin {
    let (reader, writer) = split(stream);
    join(Cursor::new(hello).chain(reader), writer)
}

async fn welcome(relay: Arc<Relay>, mut stream: TcpStream, visitor: SocketAddr) -> Result<()> {
    let guest = relay.connections.enter(visitor.ip());
    let _guest = guest.ok_or("It has too many connections")?;
    let (hello, caller) = timeout(HANDSHAKE_TIME, read_hello(&mut stream)).await??;
    match caller {
        Caller::Tunnel => {
            let stream = accept_tls(&relay.tunnel_tls, replay(hello, stream)).await?;
            tunnel::serve(relay, stream).await
        }
        Caller::Visitor { domain } => {
            let visits = relay.visits.clone();
            let welcoming = welcome_visitor(relay, stream, hello, visitor, domain);
            visits.track_future(welcoming).await
        }
    }
}

pub async fn serve(relay: Arc<Relay>, listener: TcpListener) {
    let welcoming = |stream, visitor| {
        let relay = relay.clone();
        tokio::spawn(async move {
            let _ = welcome(relay, stream, visitor).await;
        });
    };
    accept_until(&relay.draining, listener, welcoming).await;
}
