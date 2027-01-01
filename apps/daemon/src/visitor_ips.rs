use std::{
    net::{Ipv4Addr, SocketAddr},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

use socket2::{Domain, Socket, Type};
use tokio::{
    net::{TcpSocket, TcpStream, UdpSocket},
    spawn,
    task::spawn_blocking,
    time::interval,
};

use crate::{Result, link::run};

const SENT: u32 = 0x666;
const RETURNING: u32 = 0x667;
const TABLE: &str = "7443";

fn route_replies_here() -> Result<()> {
    run(
        "nft",
        &format!(
            "add table ip folium-visitors; delete table ip folium-visitors; table ip folium-visitors {{
                chain sent {{ type filter hook output priority -150; meta mark {SENT} ct mark set {RETURNING}; }};
                chain returning {{ type filter hook prerouting priority -150; ct mark {RETURNING} meta mark set {RETURNING}; }};
            }}"
        ),
    )?;
    run(
        "ip",
        &format!("route replace local default dev lo table {TABLE}"),
    )?;
    if run("ip", &format!("rule show pref {TABLE}"))?.is_empty() {
        run(
            "ip",
            &format!("rule add pref {TABLE} fwmark {RETURNING} lookup {TABLE}"),
        )?;
    }
    Ok(())
}

async fn keep_routing(is_routing: Arc<AtomicBool>) {
    let mut every = interval(Duration::from_secs(30));
    let mut is_first = true;
    loop {
        every.tick().await;
        let routed = spawn_blocking(route_replies_here).await;
        let routed = routed.unwrap_or_else(|error| Err(error.into()));
        let was_routing = is_routing.swap(routed.is_ok(), Ordering::Relaxed);
        if let Err(error) = routed
            && (is_first || was_routing)
        {
            eprintln!("Apps on public ports won’t see visitors’ IPs: {error}");
        }
        is_first = false;
    }
}

pub struct VisitorIps {
    is_routing: Arc<AtomicBool>,
}

impl VisitorIps {
    pub fn keep() -> Self {
        let is_routing = Arc::new(AtomicBool::default());
        spawn(keep_routing(is_routing.clone()));
        Self { is_routing }
    }

    fn open(&self, kind: Type, visitor: Option<Ipv4Addr>) -> Result<Socket> {
        let socket = Socket::new(Domain::IPV4, kind.nonblocking(), None)?;
        let can_show = |ip: &Ipv4Addr| !ip.is_private() && !ip.is_loopback();
        let visitor = visitor.filter(can_show);
        if let Some(visitor) = visitor.filter(|_| self.is_routing.load(Ordering::Relaxed)) {
            socket.set_ip_transparent_v4(true)?;
            socket.set_mark(SENT)?;
            socket.bind(&SocketAddr::from((visitor, 0)).into())?;
        }
        Ok(socket)
    }

    pub async fn connect_tcp(
        &self,
        visitor: Option<Ipv4Addr>,
        app: SocketAddr,
    ) -> Result<TcpStream> {
        let socket = self.open(Type::STREAM, visitor)?;
        let app = TcpSocket::from_std_stream(socket.into())
            .connect(app)
            .await?;
        app.set_nodelay(true)?;
        Ok(app)
    }

    pub async fn connect_udp(
        &self,
        visitor: Option<Ipv4Addr>,
        app: SocketAddr,
    ) -> Result<UdpSocket> {
        let socket = UdpSocket::from_std(self.open(Type::DGRAM, visitor)?.into())?;
        socket.connect(app).await?;
        Ok(socket)
    }
}
