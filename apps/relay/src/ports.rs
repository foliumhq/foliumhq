use std::{collections::HashMap, net::SocketAddr, sync::Arc, time::Duration};

use bytes::Bytes;
use futures_util::{SinkExt, StreamExt};
use tokio::{
    io::{copy_bidirectional, split},
    net::{TcpListener, UdpSocket},
    sync::mpsc::{self, Receiver, Sender},
    time::{sleep, timeout},
};
use tokio_util::{
    codec::{FramedRead, FramedWrite, LengthDelimitedCodec},
    task::AbortOnDropHandle,
};

use crate::{
    Failure, Relay, Result,
    sockets::{accept, listen, listen_udp},
    tunnel::Tunnel,
};

const LONGEST_SILENCE: Duration = Duration::from_secs(60);
const PACKETS_AHEAD: usize = 64;
const LARGEST_PACKET: usize = 65_535;
const VISITORS_PER_PORT: usize = 4096;

fn find_tunnel(relay: &Relay, name: &str) -> Option<Arc<Tunnel>> {
    let tunnel = relay.registry.get(name)?;
    relay.traffic.has_left(&tunnel.server_id).then_some(tunnel)
}

async fn serve_tcp(relay: Arc<Relay>, port: u16, listener: TcpListener) {
    loop {
        let (mut stream, visitor) = accept(&listener).await;
        let Some(tunnel) = find_tunnel(&relay, &format!("tcp:{port}")) else {
            continue;
        };
        let mut app = tunnel.open(format!("/ports/tcp/{port}?visitor={}", visitor.ip()));
        relay
            .visits
            .spawn(async move { copy_bidirectional(&mut stream, &mut app).await });
    }
}

async fn exchange_packets(
    tunnel: Arc<Tunnel>,
    port: u16,
    socket: Arc<UdpSocket>,
    visitor: SocketAddr,
    mut packets: Receiver<Bytes>,
) -> Result<()> {
    let codec = LengthDelimitedCodec::builder()
        .length_field_type::<u16>()
        .new_codec();
    let path = format!("/ports/udp/{port}?visitor={}", visitor.ip());
    let (reader, writer) = split(tunnel.open(path));
    let mut from_app = FramedRead::new(reader, codec.clone());
    let mut to_app = FramedWrite::new(writer, codec);
    loop {
        let exchanging = async {
            tokio::select! {
                packet = packets.recv() => to_app.send(packet.ok_or("The port closed")?).await?,
                packet = from_app.next() => {
                    let packet = packet.ok_or("The app hung up")??;
                    let _ = socket.send_to(&packet, visitor).await;
                }
            }
            Ok::<_, Failure>(())
        };
        timeout(LONGEST_SILENCE, exchanging).await??;
    }
}

async fn serve_udp(relay: Arc<Relay>, port: u16, socket: UdpSocket) {
    let socket = Arc::new(socket);
    let mut visitors: HashMap<SocketAddr, Sender<Bytes>> = HashMap::new();
    let mut buffer = vec![0; LARGEST_PACKET];
    loop {
        let Ok((length, visitor)) = socket.recv_from(&mut buffer).await else {
            continue;
        };
        let is_open = visitors
            .get(&visitor)
            .is_some_and(|packets| !packets.is_closed());
        if !is_open {
            visitors.retain(|_, packets| !packets.is_closed());
            let tunnel = find_tunnel(&relay, &format!("udp:{port}"));
            let Some(tunnel) = tunnel.filter(|_| visitors.len() < VISITORS_PER_PORT) else {
                continue;
            };
            let (sender, packets) = mpsc::channel(PACKETS_AHEAD);
            tokio::spawn(exchange_packets(
                tunnel,
                port,
                socket.clone(),
                visitor,
                packets,
            ));
            visitors.insert(visitor, sender);
        }
        if let Some(packets) = visitors.get(&visitor) {
            let _ = packets.try_send(Bytes::copy_from_slice(&buffer[..length]));
        }
    }
}

fn open(relay: &Arc<Relay>, name: &str) -> Result<AbortOnDropHandle<()>> {
    let (protocol, port) = name.split_once(':').ok_or("That isn’t a port")?;
    let port = port.parse()?;
    let relay = relay.clone();
    let serving = match protocol {
        "tcp" => tokio::spawn(serve_tcp(relay, port, listen(port)?)),
        "udp" => tokio::spawn(serve_udp(relay, port, listen_udp(port)?)),
        _ => return Err("That isn’t a protocol".into()),
    };
    Ok(AbortOnDropHandle::new(serving))
}

pub async fn keep_open(relay: Arc<Relay>) {
    let mut changes = relay.registry.watch();
    let mut opened = HashMap::new();
    while !relay.draining.is_cancelled() {
        changes.mark_unchanged();
        let mut wanted = relay.registry.list_connected();
        wanted.retain(|name| name.contains(':'));
        opened.retain(|name, _| wanted.contains(name));
        for name in wanted {
            if opened.contains_key(&name) {
                continue;
            }
            match open(&relay, &name) {
                Ok(serving) => {
                    opened.insert(name, serving);
                }
                Err(error) => eprintln!("Couldn’t open {name}: {error}"),
            }
        }
        tokio::select! {
            _ = changes.changed() => {}
            _ = sleep(Duration::from_secs(5)) => {}
            _ = relay.draining.cancelled() => {}
        }
    }
    sleep(Duration::from_secs(2)).await;
}
