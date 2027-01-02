use std::{
    collections::HashMap,
    net::{IpAddr, SocketAddr},
    sync::Arc,
    time::{Duration, Instant},
};

use bytes::Bytes;
use futures_util::{SinkExt, StreamExt};
use tokio::{
    io::{DuplexStream, copy_bidirectional, split},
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
    patient::Patient,
    postgres,
    sockets::{accept, listen, listen_udp},
    tunnel::Tunnel,
};

const LONGEST_SILENCE: Duration = Duration::from_secs(60);
const PACKETS_AHEAD: usize = 64;
const LARGEST_PACKET: usize = 65_535;
const VISITORS_PER_PORT: usize = 4096;
const VISITORS_PER_IP: usize = 1024;
const SHORTEST_SILENCE: Duration = Duration::from_secs(1);

struct Visitor {
    packets: Sender<Bytes>,
    seen_at: Instant,
}

pub fn find_tunnel(relay: &Relay, name: &str) -> Option<Arc<Tunnel>> {
    let tunnel = relay.routes.get(name)?;
    let is_open = relay.traffic.has_left(&tunnel.server_id) && !relay.memory.is_full();
    is_open.then_some(tunnel)
}

async fn serve_tcp(relay: Arc<Relay>, port: u16, listener: TcpListener) {
    loop {
        let (visitor, address) = accept(&listener).await;
        let Some(tunnel) = find_tunnel(&relay, &format!("tcp:{port}")) else {
            continue;
        };
        let Some(guest) = relay.connections.enter(address.ip()) else {
            continue;
        };
        let path = format!("/ports/tcp/{port}?visitor={}", address.ip());
        let mut app = tunnel.open(&relay, path);
        let mut visitor = Patient::new(relay.clone(), visitor);
        relay.visits.spawn(async move {
            let _guest = guest;
            copy_bidirectional(&mut visitor, &mut app).await
        });
    }
}

async fn exchange_packets(
    app: DuplexStream,
    socket: Arc<UdpSocket>,
    visitor: SocketAddr,
    mut packets: Receiver<Bytes>,
) -> Result<()> {
    let codec = LengthDelimitedCodec::builder()
        .length_field_type::<u16>()
        .new_codec();
    let (reader, writer) = split(app);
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

fn make_room(visitors: &mut HashMap<SocketAddr, Visitor>, ip: IpAddr) -> bool {
    visitors.retain(|_, known| !known.packets.is_closed());
    let from_ip = visitors.keys().filter(|known| known.ip() == ip).count();
    let is_crowd = from_ip >= VISITORS_PER_IP;
    if !is_crowd && visitors.len() < VISITORS_PER_PORT {
        return true;
    }
    let quietest = visitors
        .iter()
        .filter(|(known, _)| !is_crowd || known.ip() == ip)
        .min_by_key(|(_, known)| known.seen_at)
        .map(|(visitor, known)| (*visitor, known.seen_at.elapsed()));
    quietest.is_some_and(|(visitor, silence)| {
        silence > SHORTEST_SILENCE && visitors.remove(&visitor).is_some()
    })
}

async fn serve_udp(relay: Arc<Relay>, port: u16, socket: UdpSocket) {
    let socket = Arc::new(socket);
    let mut visitors: HashMap<SocketAddr, Visitor> = HashMap::new();
    let mut buffer = vec![0; LARGEST_PACKET];
    loop {
        let Ok((length, visitor)) = socket.recv_from(&mut buffer).await else {
            continue;
        };
        let is_open = visitors
            .get(&visitor)
            .is_some_and(|known| !known.packets.is_closed());
        if !is_open {
            let Some(tunnel) = find_tunnel(&relay, &format!("udp:{port}")) else {
                continue;
            };
            if !make_room(&mut visitors, visitor.ip()) {
                continue;
            }
            let (sender, packets) = mpsc::channel(PACKETS_AHEAD);
            let path = format!("/ports/udp/{port}?visitor={}", visitor.ip());
            let app = tunnel.open(&relay, path);
            tokio::spawn(exchange_packets(app, socket.clone(), visitor, packets));
            let seen_at = Instant::now();
            visitors.insert(
                visitor,
                Visitor {
                    packets: sender,
                    seen_at,
                },
            );
        }
        if let Some(known) = visitors.get_mut(&visitor) {
            known.seen_at = Instant::now();
            let _ = known
                .packets
                .try_send(Bytes::copy_from_slice(&buffer[..length]));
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
        "postgres" => {
            let listener = listen(port)?;
            tokio::spawn(async move {
                if let Err(error) = postgres::serve(relay, port, listener).await {
                    eprintln!("Couldn’t serve the database on port {port}: {error}");
                }
            })
        }
        _ => return Err("That isn’t a protocol".into()),
    };
    Ok(AbortOnDropHandle::new(serving))
}

pub async fn keep_open(relay: Arc<Relay>) {
    let mut changes = relay.routes.watch();
    let mut opened = HashMap::new();
    while !relay.draining.is_cancelled() {
        changes.mark_unchanged();
        let wanted = relay.routes.list_ports();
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
