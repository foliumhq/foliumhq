use std::{io, net::SocketAddr, pin::pin, time::Duration};

use socket2::{Domain, Protocol, SockRef, Socket, TcpKeepalive, Type};
use tokio::{
    net::{TcpListener, TcpStream, UdpSocket},
    time::sleep,
};
use tokio_util::sync::CancellationToken;

use crate::Result;

const BACKLOG: i32 = 4096;
const MOST_UNSENT: u32 = 128 * 1024;
const LONGEST_STALL: Duration = Duration::from_secs(60);
pub const CLOSE_TIME: Duration = Duration::from_millis(50);

fn bind(port: u16, kind: Type, protocol: Protocol) -> Result<Socket> {
    let socket = Socket::new(Domain::IPV4, kind.nonblocking(), Some(protocol))?;
    socket.set_reuse_port(true)?;
    if protocol == Protocol::TCP {
        socket.set_reuse_address(true)?;
    }
    socket.bind(&SocketAddr::from(([0, 0, 0, 0], port)).into())?;
    Ok(socket)
}

pub fn listen(port: u16) -> Result<TcpListener> {
    let socket = bind(port, Type::STREAM, Protocol::TCP)?;
    socket.listen(BACKLOG)?;
    Ok(TcpListener::from_std(socket.into())?)
}

pub fn listen_udp(port: u16) -> Result<UdpSocket> {
    let socket = bind(port, Type::DGRAM, Protocol::UDP)?;
    Ok(UdpSocket::from_std(socket.into())?)
}

pub async fn accept_until(
    draining: &CancellationToken,
    listener: TcpListener,
    welcome: impl Fn(TcpStream, SocketAddr),
) {
    let mut closing = pin!(async {
        draining.cancelled().await;
        sleep(CLOSE_TIME).await;
    });
    loop {
        tokio::select! {
            biased;
            _ = &mut closing => return,
            (stream, visitor) = accept(&listener) => welcome(stream, visitor),
        }
    }
}

fn prepare(stream: &TcpStream) -> io::Result<()> {
    stream.set_nodelay(true)?;
    let socket = SockRef::from(stream);
    socket.set_tcp_notsent_lowat(MOST_UNSENT)?;
    socket.set_tcp_user_timeout(Some(LONGEST_STALL))?;
    socket.set_tcp_keepalive(&TcpKeepalive::new().with_time(LONGEST_STALL))
}

pub async fn accept(listener: &TcpListener) -> (TcpStream, SocketAddr) {
    loop {
        match listener.accept().await {
            Ok((stream, visitor)) => {
                let _ = prepare(&stream);
                return (stream, visitor);
            }
            Err(error) => {
                eprintln!("Couldn’t accept a connection: {error}");
                sleep(Duration::from_millis(100)).await;
            }
        }
    }
}
