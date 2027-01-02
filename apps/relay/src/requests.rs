use std::{convert::Infallible, net::IpAddr, sync::Arc, time::Duration};

use http_body_util::BodyExt;
use hyper::{
    HeaderMap, Request, Response, StatusCode, Uri, Version,
    body::Incoming,
    header::{
        CONNECTION, CONTENT_TYPE, COOKIE, FORWARDED, HOST, HeaderName, HeaderValue, TE, TRAILER,
        TRANSFER_ENCODING, UPGRADE,
    },
    http::uri::Authority,
    service::service_fn,
    upgrade::OnUpgrade,
};
use hyper_util::{
    rt::{TokioExecutor, TokioIo, TokioTimer},
    server::conn::auto,
};
use tokio::{io::copy_bidirectional, time::sleep};

use crate::{
    Body, Relay, Result,
    streams::{AnyStream, BUFFER_SIZE},
    to_body,
};

const LAST_REQUEST_TIME: Duration = Duration::from_secs(5);
const HOP_BY_HOP: [HeaderName; 7] = [
    CONNECTION,
    HeaderName::from_static("keep-alive"),
    HeaderName::from_static("proxy-connection"),
    TE,
    TRAILER,
    TRANSFER_ENCODING,
    UPGRADE,
];
const FORWARDED_FOR: HeaderName = HeaderName::from_static("x-forwarded-for");
const FORWARDED_HOST: HeaderName = HeaderName::from_static("x-forwarded-host");
const FORWARDED_PROTO: HeaderName = HeaderName::from_static("x-forwarded-proto");
const REAL_IP: HeaderName = HeaderName::from_static("x-real-ip");
const SET_BY_RELAY: [HeaderName; 6] = [
    FORWARDED,
    FORWARDED_FOR,
    FORWARDED_HOST,
    HeaderName::from_static("x-forwarded-port"),
    FORWARDED_PROTO,
    REAL_IP,
];

fn answer(status: StatusCode, text: &'static str) -> Response<Body> {
    let mut response = Response::new(to_body(text));
    *response.status_mut() = status;
    let content_type = HeaderValue::from_static("text/plain; charset=utf-8");
    response.headers_mut().insert(CONTENT_TYPE, content_type);
    response
}

fn remove_hop_by_hop(headers: &mut HeaderMap) {
    let connections: Vec<HeaderValue> = headers.get_all(CONNECTION).iter().cloned().collect();
    let listed = connections.iter().filter_map(|value| value.to_str().ok());
    for name in listed.flat_map(|value| value.split(',')) {
        headers.remove(name.trim());
    }
    for name in HOP_BY_HOP {
        headers.remove(name);
    }
}

fn remove_forged(headers: &mut HeaderMap) {
    let is_forged = |name: &&HeaderName| {
        let name = name.as_str().replace('_', "-");
        SET_BY_RELAY.iter().any(|known| known.as_str() == name)
    };
    let forged: Vec<HeaderName> = headers.keys().filter(is_forged).cloned().collect();
    for name in forged {
        headers.remove(name);
    }
}

fn join_cookies(headers: &mut HeaderMap) -> Result<()> {
    let cookies: Vec<&[u8]> = headers
        .get_all(COOKIE)
        .iter()
        .map(|c| c.as_bytes())
        .collect();
    if cookies.len() > 1 {
        let cookies = HeaderValue::from_bytes(&cookies.join(&b"; "[..]))?;
        headers.insert(COOKIE, cookies);
    }
    Ok(())
}

fn find_host<B>(request: &Request<B>) -> Option<Authority> {
    let host = request.headers().get(HOST);
    let from_header = || host?.to_str().ok()?.parse().ok();
    request.uri().authority().cloned().or_else(from_header)
}

fn get_protocol(headers: &HeaderMap) -> Option<HeaderValue> {
    let connection = headers.get(CONNECTION)?.to_str().ok()?;
    let mut options = connection.split(',');
    let is_upgrade = options.any(|option| option.trim().eq_ignore_ascii_case("upgrade"));
    headers.get(UPGRADE).filter(|_| is_upgrade).cloned()
}

fn prepare<B>(request: &mut Request<B>, host: &Authority, visitor: IpAddr) -> Result<()> {
    let path = request.uri().path_and_query().cloned();
    *request.uri_mut() = path.map_or(Uri::from_static("/"), Uri::from);
    *request.version_mut() = Version::HTTP_11;
    let headers = request.headers_mut();
    let protocol = get_protocol(headers);
    remove_hop_by_hop(headers);
    remove_forged(headers);
    join_cookies(headers)?;
    let host = HeaderValue::from_str(host.as_str())?;
    let address = HeaderValue::from_str(&visitor.to_string())?;
    headers.insert(HOST, host.clone());
    headers.insert(FORWARDED_HOST, host);
    headers.insert(FORWARDED_FOR, address.clone());
    headers.insert(REAL_IP, address);
    headers.insert(FORWARDED_PROTO, HeaderValue::from_static("https"));
    if let Some(protocol) = protocol {
        headers.insert(CONNECTION, HeaderValue::from_static("upgrade"));
        headers.insert(UPGRADE, protocol);
    }
    Ok(())
}

async fn connect(visitor: OnUpgrade, app: OnUpgrade) -> Result<()> {
    let (visitor, app) = tokio::try_join!(visitor, app)?;
    copy_bidirectional(&mut TokioIo::new(visitor), &mut TokioIo::new(app)).await?;
    Ok(())
}

async fn forward(
    relay: &Arc<Relay>,
    mut request: Request<Incoming>,
    domain: &str,
    visitor: IpAddr,
) -> Result<Response<Body>> {
    let host = find_host(&request);
    let host = host.filter(|host| host.host().eq_ignore_ascii_case(domain));
    let Some(host) = host else {
        let text = "This connection is for another domain";
        return Ok(answer(StatusCode::MISDIRECTED_REQUEST, text));
    };
    let Some(tunnel) = relay.routes.find(domain).await else {
        let text = "The server of this site is disconnected";
        return Ok(answer(StatusCode::BAD_GATEWAY, text));
    };
    if request.uri().path() == "/.well-known/folium" {
        return Ok(Response::new(to_body(tunnel.server_id.clone())));
    }
    if !relay.traffic.has_left(&tunnel.server_id) {
        let text = "The server of this site used all its traffic for the month";
        return Ok(answer(StatusCode::SERVICE_UNAVAILABLE, text));
    }

    let Some(guest) = relay.requests.enter(visitor) else {
        let text = "Your network has too many requests open at once";
        return Ok(answer(StatusCode::TOO_MANY_REQUESTS, text));
    };
    if relay.memory.is_full() {
        let text = "This relay is too busy. Try again in a moment";
        return Ok(answer(StatusCode::SERVICE_UNAVAILABLE, text));
    }

    let from_visitor = hyper::upgrade::on(&mut request);
    prepare(&mut request, &host, visitor)?;
    let apps = tunnel.apps.lock().clone();
    let mut response = apps.send(relay, &tunnel, domain, request).await?;

    let protocol = get_protocol(response.headers());
    let from_app = hyper::upgrade::on(&mut response);
    remove_hop_by_hop(response.headers_mut());
    if response.status() == StatusCode::SWITCHING_PROTOCOLS {
        let headers = response.headers_mut();
        headers.insert(CONNECTION, HeaderValue::from_static("upgrade"));
        headers.insert(UPGRADE, protocol.ok_or("It upgraded to nothing")?);
        relay.visits.spawn(async move {
            let _guest = guest;
            connect(from_visitor, from_app).await
        });
        return Ok(response.map(|_| to_body("")));
    }
    Ok(response.map(|body| {
        let body = body.map_frame(move |frame| {
            let _ = &guest;
            frame
        });
        body.map_err(Into::into).boxed()
    }))
}

pub async fn serve(relay: Arc<Relay>, stream: AnyStream, domain: String, visitor: IpAddr) {
    let mut builder = auto::Builder::new(TokioExecutor::new());
    builder
        .http1()
        .timer(TokioTimer::new())
        .max_buf_size(BUFFER_SIZE)
        .header_read_timeout(Duration::from_secs(60));
    builder
        .http2()
        .timer(TokioTimer::new())
        .max_concurrent_streams(100)
        .max_send_buf_size(BUFFER_SIZE)
        .keep_alive_interval(Duration::from_secs(30));
    let draining = relay.draining.clone();
    let closing = async {
        draining.cancelled().await;
        sleep(LAST_REQUEST_TIME).await;
    };
    let domain: Arc<str> = domain.into();
    let service = service_fn(move |request| {
        let (relay, domain) = (relay.clone(), domain.clone());
        async move {
            let can_close = request.version() == Version::HTTP_11;
            let forwarded = forward(&relay, request, &domain, visitor).await;
            let failed = |_| answer(StatusCode::BAD_GATEWAY, "This app isn’t answering");
            let mut response = forwarded.unwrap_or_else(failed);
            if can_close
                && relay.draining.is_cancelled()
                && response.status() != StatusCode::SWITCHING_PROTOCOLS
            {
                let headers = response.headers_mut();
                headers.insert(CONNECTION, HeaderValue::from_static("close"));
            }
            Ok::<_, Infallible>(response)
        }
    });
    let connection = builder.serve_connection_with_upgrades(TokioIo::new(stream), service);
    let mut connection = std::pin::pin!(connection);
    tokio::select! {
        _ = connection.as_mut() => return,
        _ = closing => connection.as_mut().graceful_shutdown(),
    }
    let _ = connection.await;
}
