use std::{
    collections::HashMap,
    fs::File,
    io::Read,
    net::{Ipv4Addr, SocketAddr, SocketAddrV4, ToSocketAddrs, UdpSocket},
    time::{Duration, Instant},
};

use socket2::{Domain, Protocol, Socket, Type};
use tokio::{
    sync::watch::{Receiver, Sender},
    task::spawn_blocking,
    time::timeout,
};

use crate::{
    Result,
    link::LISTEN_PORT,
    protocol::{ProtocolDesired, Report},
};

const ATTEMPTS: usize = 3;
const ANSWER_TIMEOUT: Duration = Duration::from_secs(1);
const UDP_HEADER: usize = 8;
const STUN_HEADER: usize = 20;
const MAGIC_COOKIE: [u8; 4] = [0x21, 0x12, 0xa4, 0x42];
const MAPPED_ADDRESS: u16 = 0x20;

type Answers = HashMap<String, Option<String>>;

fn get_checksum(source: Ipv4Addr, destination: Ipv4Addr, packet: &[u8]) -> u16 {
    let mut bytes = [source.octets(), destination.octets()].concat();
    bytes.extend([0, 17]);
    bytes.extend((packet.len() as u16).to_be_bytes());
    bytes.extend(packet);
    let words = bytes
        .chunks(2)
        .map(|pair| u32::from(pair[0]) << 8 | u32::from(*pair.get(1).unwrap_or(&0)));
    let mut sum: u32 = words.sum();
    while sum > 0xffff {
        sum = (sum & 0xffff) + (sum >> 16);
    }
    match !(sum as u16) {
        0 => 0xffff,
        checksum => checksum,
    }
}

fn read_mapped_address(answer: &[u8]) -> Option<SocketAddrV4> {
    let mut attributes = answer.get(STUN_HEADER..)?;
    while let [kind_high, kind_low, length_high, length_low, rest @ ..] = attributes {
        let kind = u16::from_be_bytes([*kind_high, *kind_low]);
        let length = usize::from(u16::from_be_bytes([*length_high, *length_low]));
        if let (MAPPED_ADDRESS, [_, 1, port_high, port_low, a, b, c, d]) =
            (kind, rest.get(..length)?)
        {
            let [first, second, third, fourth] = MAGIC_COOKIE;
            let address = Ipv4Addr::new(a ^ first, b ^ second, c ^ third, d ^ fourth);
            let port = u16::from_be_bytes([port_high ^ first, port_low ^ second]);
            return Some(SocketAddrV4::new(address, port));
        }
        attributes = rest.get(length.next_multiple_of(4)..)?;
    }
    None
}

fn read_answer(
    packet: &[u8],
    server: SocketAddrV4,
    port: u16,
    request: &[u8],
) -> Option<SocketAddrV4> {
    let ip_header = usize::from(packet.first()? & 0xf) * 4;
    let udp = packet.get(ip_header..)?;
    let answer = udp.get(UDP_HEADER..)?;
    let is_ours = udp.get(..2)? == server.port().to_be_bytes()
        && udp.get(2..4)? == port.to_be_bytes()
        && answer.get(..2)? == [1, 1]
        && answer.get(4..STUN_HEADER)? == request.get(4..)?;
    read_mapped_address(answer).filter(|_| is_ours)
}

fn ask(server: SocketAddrV4, port: u16) -> Result<Option<SocketAddrV4>> {
    let mut socket = Socket::new(Domain::IPV4, Type::RAW, Some(Protocol::UDP))?;
    socket.connect(&SocketAddrV4::new(*server.ip(), 0).into())?;
    let source = socket.local_addr()?.as_socket_ipv4();
    let source = source.ok_or("This server has no IPv4 address")?;

    let mut request = vec![0, 1, 0, 0];
    request.extend(MAGIC_COOKIE);
    let mut transaction = [0; 12];
    File::open("/dev/urandom")?.read_exact(&mut transaction)?;
    request.extend(transaction);

    let length = (UDP_HEADER + request.len()) as u16;
    let header = [port, server.port(), length, 0].map(u16::to_be_bytes);
    let mut packet = [header.concat(), request.clone()].concat();
    let checksum = get_checksum(*source.ip(), *server.ip(), &packet);
    packet[6..UDP_HEADER].copy_from_slice(&checksum.to_be_bytes());
    socket.send(&packet)?;

    let deadline = Instant::now() + ANSWER_TIMEOUT;
    let mut buffer = [0; 1500];
    while let Some(left) = deadline.checked_duration_since(Instant::now()) {
        socket.set_read_timeout(Some(left.max(Duration::from_millis(1))))?;
        let length = socket.read(&mut buffer)?;
        let answer = read_answer(&buffer[..length], server, port, &request);
        if answer.is_some() {
            return Ok(answer);
        }
    }
    Ok(None)
}

fn find_address(server: &str) -> Option<SocketAddrV4> {
    server
        .to_socket_addrs()
        .ok()?
        .find_map(|address| match address {
            SocketAddr::V4(address) => Some(address),
            SocketAddr::V6(_) => None,
        })
}

pub fn ask_all(servers: &[String], port: u16) -> Answers {
    let found = servers
        .iter()
        .filter_map(|server| Some((server, find_address(server)?)));
    found
        .map(|(server, address)| {
            let endpoint = (0..ATTEMPTS).find_map(|_| ask(address, port).ok().flatten());
            (
                server.clone(),
                endpoint.map(|endpoint| endpoint.to_string()),
            )
        })
        .collect()
}

fn get_local_address() -> Option<String> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("1.1.1.1:53").ok()?;
    Some(socket.local_addr().ok()?.ip().to_string())
}

fn get_wanted(desired: &Option<ProtocolDesired>) -> Option<(Vec<String>, bool)> {
    let mesh = &desired.as_ref()?.mesh;
    let servers = mesh.discovery.clone().unwrap_or_default();
    Some((servers, !mesh.peers.is_empty()))
}

fn keep_known(mut answers: Answers, known: &Answers) -> Answers {
    let is_same = answers
        .iter()
        .all(|(server, endpoint)| endpoint.is_none() || known.get(server) == Some(endpoint));
    if is_same {
        for (server, endpoint) in &mut answers {
            *endpoint = endpoint.take().or(known.get(server).cloned().flatten());
        }
    }
    answers
}

pub async fn keep_discovered(
    public_key: String,
    mut desired: Receiver<Option<ProtocolDesired>>,
    latest: Sender<Option<Report>>,
) {
    let mut known = Answers::new();
    loop {
        let wanted = get_wanted(&desired.borrow_and_update());
        if let Some((servers, _)) = wanted.clone() {
            let asking =
                spawn_blocking(move || (get_local_address(), ask_all(&servers, LISTEN_PORT)));
            if let Ok((Some(local_address), answers)) = asking.await {
                known = keep_known(answers, &known);
                let report = Some(Report::Mesh {
                    public_key: public_key.clone(),
                    local_address,
                    answers: Some(known.clone()),
                });
                latest.send_if_modified(|latest| {
                    let is_new = *latest != report;
                    *latest = report;
                    is_new
                });
            }
        }
        let has_peers = wanted.as_ref().is_some_and(|(_, has_peers)| *has_peers);
        let wait = Duration::from_secs(if has_peers { 25 } else { 600 });
        let changed = desired.wait_for(|latest| get_wanted(latest) != wanted);
        if let Ok(Err(_)) = timeout(wait, changed).await {
            return;
        }
    }
}
