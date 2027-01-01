use std::{
    collections::HashMap,
    convert::Infallible,
    fs, io,
    net::{IpAddr, Ipv4Addr},
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard},
    time::{Duration, Instant},
};

use bollard::Docker;
use bytes::Bytes;
use futures_util::{SinkExt, Stream, StreamExt, stream};
use http_body_util::{BodyExt, Full, Limited, StreamBody, combinators::BoxBody};
use hyper::{
    Method, Request, Response, StatusCode,
    body::{Frame, Incoming},
};
use tokio::{
    io::{AsyncRead, AsyncWrite, AsyncWriteExt, copy, duplex, split},
    net::{TcpStream, UdpSocket},
    sync::watch::Receiver,
    time::timeout,
};
use tokio_util::{
    codec::{Framed, LengthDelimitedCodec},
    io::{ReaderStream, StreamReader},
    sync::CancellationToken,
};

use crate::{
    Result,
    containers::{get_ip, get_name},
    protocol::{ProtocolDesired, Workload},
    register::replace_private,
    visitor_ips::VisitorIps,
};

const CHUNK_SIZE: usize = 16 * 1024;
const BUFFER_SIZE: usize = 64 * 1024;
const LARGEST_PACKET: usize = 65_535;
const LARGEST_CERTIFICATE: usize = 64 * 1024;
const ADDRESS_AGE: Duration = Duration::from_secs(1);
const OPEN_TIME: Duration = Duration::from_secs(10);

type Body = BoxBody<Bytes, io::Error>;
type Addresses = HashMap<String, (Instant, IpAddr)>;

pub struct Served {
    docker: Docker,
    desired: Receiver<Option<ProtocolDesired>>,
    addresses: Mutex<Addresses>,
    certificates: PathBuf,
    visitor_ips: VisitorIps,
}

fn find_claims(desired: &ProtocolDesired) -> Option<(String, Vec<String>)> {
    let relay = desired.relay.as_ref()?;
    let live = desired.workloads.iter().filter(|workload| workload.is_live);
    let live = live.map(|workload| workload.deployment_id.clone());
    Some((relay.claims.clone(), live.collect()))
}

fn find_visitor(request: &Request<Incoming>) -> Option<Ipv4Addr> {
    let visitor = request.uri().query()?.strip_prefix("visitor=")?;
    visitor.parse().ok()
}

fn to_body(content: impl Into<Bytes>) -> Body {
    Full::new(content.into())
        .map_err(|never| match never {})
        .boxed()
}

fn to_stream(frames: impl Stream<Item = io::Result<Frame<Bytes>>> + Send + Sync + 'static) -> Body {
    BodyExt::boxed(StreamBody::new(frames))
}

fn exchange(
    app: impl AsyncRead + AsyncWrite + Send + Sync + 'static,
    body: Incoming,
) -> Response<Body> {
    let (from_app, mut to_app) = split(app);
    tokio::spawn(async move {
        let body = body.map_err(io::Error::other).into_data_stream();
        copy(&mut StreamReader::new(body), &mut to_app).await?;
        to_app.shutdown().await
    });
    let chunks = ReaderStream::with_capacity(from_app, CHUNK_SIZE);
    let frames = chunks.map(|chunk| chunk.map(Frame::data));
    Response::new(to_stream(frames))
}

async fn exchange_packets(
    socket: UdpSocket,
    relay: impl AsyncRead + AsyncWrite + Unpin,
) -> Result<()> {
    let codec = LengthDelimitedCodec::builder()
        .length_field_type::<u16>()
        .new_codec();
    let mut relay = Framed::new(relay, codec);
    let mut buffer = vec![0; LARGEST_PACKET];
    loop {
        tokio::select! {
            packet = relay.next() => {
                let _ = socket.send(&packet.ok_or("The visitor left")??).await;
            }
            received = socket.recv(&mut buffer) => if let Ok(length) = received {
                relay.send(Bytes::copy_from_slice(&buffer[..length])).await?;
            }
        }
    }
}

impl Served {
    pub fn new(state_dir: &str, desired: Receiver<Option<ProtocolDesired>>) -> Result<Self> {
        let certificates = Path::new(state_dir).join("certificates");
        fs::create_dir_all(&certificates)?;
        Ok(Self {
            docker: Docker::connect_with_local_defaults()?,
            desired,
            addresses: Mutex::default(),
            certificates,
            visitor_ips: VisitorIps::keep(),
        })
    }

    pub async fn answer(
        &self,
        request: Request<Incoming>,
        leaving: &CancellationToken,
    ) -> Result<Response<Body>, Infallible> {
        let path = request.uri().path().to_string();
        let parts: Vec<&str> = path.split('/').skip(1).collect();
        let answered = match (request.method(), parts.as_slice()) {
            (&Method::GET, ["claims"]) => Ok(self.send_claims()),
            (&Method::POST, ["leave"]) => {
                leaving.cancel();
                Ok(Response::new(to_body("")))
            }
            (&Method::POST, ["domains", name]) => self.open_domain(name, request).await,
            (&Method::POST, ["ports", protocol, port]) => {
                self.open_port(protocol, port, request).await
            }
            (&Method::GET, ["certificates", name]) => self.load_certificate(name),
            (&Method::PUT, ["certificates", name]) => self.save_certificate(name, request).await,
            _ => Err("There’s nothing there".into()),
        };
        Ok(answered.unwrap_or_else(|error| {
            let mut refused = Response::new(to_body(error.to_string()));
            *refused.status_mut() = StatusCode::BAD_GATEWAY;
            refused
        }))
    }

    fn send_claims(&self) -> Response<Body> {
        let start = (self.desired.clone(), None);
        let lines = stream::unfold(start, |(mut desired, sent)| async move {
            loop {
                let latest = desired.borrow_and_update().as_ref().and_then(find_claims);
                if latest.is_some() && latest != sent {
                    let claims = latest.as_ref().map(|(claims, _)| format!("{claims}\n"));
                    let line = Frame::data(claims.unwrap_or_default().into());
                    return Some((Ok(line), (desired, latest)));
                }
                desired.changed().await.ok()?;
            }
        });
        Response::new(to_stream(lines))
    }

    fn find_workload(&self, is_wanted: impl Fn(&&Workload) -> bool) -> Option<Workload> {
        let desired = self.desired.borrow();
        desired.as_ref()?.workloads.iter().rfind(is_wanted).cloned()
    }

    fn list_known(&self) -> Result<MutexGuard<'_, Addresses>> {
        let addresses = self.addresses.lock();
        let mut addresses = addresses.map_err(|error| error.to_string())?;
        addresses.retain(|_, (found_at, _)| found_at.elapsed() < ADDRESS_AGE);
        Ok(addresses)
    }

    async fn find_ip(&self, workload: &Workload) -> Result<IpAddr> {
        let name = get_name(workload);
        if let Some(ip) = self.list_known()?.get(&name) {
            return Ok(ip.1);
        }
        let container = self.docker.inspect_container(&name, None).await?;
        let ip = get_ip(workload, &container).ok_or("It isn’t running")?;
        self.list_known()?.insert(name, (Instant::now(), ip));
        Ok(ip)
    }

    async fn connect(&self, workload: &Workload, port: u16) -> Result<TcpStream> {
        let connecting = async {
            let ip = self.find_ip(workload).await?;
            let app = TcpStream::connect((ip, port)).await?;
            app.set_nodelay(true)?;
            Ok(app)
        };
        timeout(OPEN_TIME, connecting).await?
    }

    async fn open_domain(&self, name: &str, request: Request<Incoming>) -> Result<Response<Body>> {
        let serves = |workload: &&Workload| {
            let mut domains = workload.public_domains.iter();
            domains.any(|domain| domain == name)
        };
        let workload = self.find_workload(serves).ok_or("It isn’t here")?;
        let port = workload.port.ok_or("It has no port")?.try_into()?;
        let app = self.connect(&workload, port).await?;
        Ok(exchange(app, request.into_body()))
    }

    async fn open_port(
        &self,
        protocol: &str,
        public_port: &str,
        request: Request<Incoming>,
    ) -> Result<Response<Body>> {
        let public_port: i64 = public_port.parse()?;
        let port = self.desired.borrow().as_ref().and_then(|desired| {
            let mut ports = desired.relay.as_ref()?.ports.iter();
            let port = ports.find(|port| {
                port.public_port == public_port && port.protocol.to_string() == protocol
            });
            port.cloned()
        });
        let port = port.ok_or("It isn’t here")?;
        let is_owner = |workload: &&Workload| workload.deployment_id == port.deployment_id;
        let workload = self.find_workload(is_owner).ok_or("It isn’t running")?;
        let ip = timeout(OPEN_TIME, self.find_ip(&workload)).await??;
        let app = (ip, port.port.try_into()?).into();
        let visitor = find_visitor(&request);
        if protocol == "tcp" {
            let connecting = self.visitor_ips.connect_tcp(visitor, app);
            let app = timeout(OPEN_TIME, connecting).await??;
            return Ok(exchange(app, request.into_body()));
        }
        let socket = self.visitor_ips.connect_udp(visitor, app).await?;
        let (relay, packets) = duplex(BUFFER_SIZE);
        tokio::spawn(exchange_packets(socket, packets));
        Ok(exchange(relay, request.into_body()))
    }

    fn get_certificate_path(&self, name: &str) -> Result<PathBuf> {
        let desired = self.desired.borrow();
        let relay = desired.as_ref().and_then(|desired| desired.relay.as_ref());
        let mut domains = relay.into_iter().flat_map(|relay| &relay.domains);
        if !domains.any(|domain| domain == name) {
            return Err("It isn’t here".into());
        }
        Ok(self.certificates.join(name))
    }

    fn load_certificate(&self, name: &str) -> Result<Response<Body>> {
        let sealed = fs::read(self.get_certificate_path(name)?)?;
        Ok(Response::new(to_body(sealed)))
    }

    async fn save_certificate(
        &self,
        name: &str,
        request: Request<Incoming>,
    ) -> Result<Response<Body>> {
        let path = self.get_certificate_path(name)?;
        let sealed = Limited::new(request.into_body(), LARGEST_CERTIFICATE);
        replace_private(&path, sealed.collect().await?.to_bytes())?;
        Ok(Response::new(to_body("")))
    }
}
