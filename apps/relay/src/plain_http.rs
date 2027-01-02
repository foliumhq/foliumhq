use std::{convert::Infallible, sync::Arc};

use hyper::{
    Method, Request, Response, StatusCode, body::Incoming, header::HOST, header::LOCATION,
    server::conn::http1, service::service_fn,
};
use hyper_util::rt::{TokioIo, TokioTimer};
use serde::Deserialize;
use serde_json::json;
use tokio::net::{TcpListener, TcpStream};

use crate::{Body, Relay, Result, folium, sockets::accept_until, to_body};

const ROUTES_PATH: &str = "/.well-known/folium-relay/routes";

#[derive(Deserialize)]
struct Package {
    version: String,
}

fn redirect(request: &Request<Incoming>) -> Result<Response<Body>> {
    let host = request.headers().get(HOST).ok_or("It named no host")?;
    let host = host.to_str()?;
    let path = request.uri().path_and_query();
    let path = path.map_or("/", |path| path.as_str());
    let redirect = Response::builder()
        .status(StatusCode::PERMANENT_REDIRECT)
        .header(LOCATION, format!("https://{host}{path}"));
    Ok(redirect.body(to_body(""))?)
}

async fn answer(relay: &Arc<Relay>, request: Request<Incoming>) -> Result<Response<Body>> {
    let path = request.uri().path();
    if path == ROUTES_PATH {
        return match *request.method() {
            Method::PUT => folium::accept(relay, request).await,
            _ => folium::describe(relay).await,
        };
    }
    if path == "/.well-known/folium-relay" {
        let Package { version } = serde_json::from_str(include_str!("../package.json"))?;
        return Ok(Response::new(to_body(
            json!({ "version": version }).to_string(),
        )));
    }
    if let Some(token) = path.strip_prefix("/.well-known/acme-challenge/")
        && let Some(proof) = relay.certificates.prove(token)
    {
        return Ok(Response::new(to_body(proof)));
    }
    redirect(&request)
}

async fn welcome(relay: Arc<Relay>, stream: TcpStream) {
    let service = service_fn(async |request| {
        let answered = answer(&relay, request).await.unwrap_or_else(|error| {
            let mut refused = Response::new(to_body(error.to_string()));
            *refused.status_mut() = StatusCode::BAD_REQUEST;
            refused
        });
        Result::<_, Infallible>::Ok(answered)
    });
    let _ = http1::Builder::new()
        .timer(TokioTimer::new())
        .serve_connection(TokioIo::new(stream), service)
        .await;
}

pub async fn serve(relay: Arc<Relay>, listener: TcpListener) {
    let welcoming = |stream, _| {
        tokio::spawn(welcome(relay.clone(), stream));
    };
    accept_until(&relay.draining, listener, welcoming).await;
}
