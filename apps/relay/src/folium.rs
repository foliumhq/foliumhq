use std::{sync::Arc, time::Duration};

use aws_lc_rs::rand;
use http_body_util::{BodyExt, Limited};
use hyper::{Request, Response, body::Incoming, header::AUTHORIZATION};
use serde::Serialize;
use tokio::{fs, sync::Mutex, time::timeout};

use crate::{
    Body, Relay, Result,
    routes::Table,
    secret::{Secret, to_hex},
    to_body,
};

const PATH: &str = "data/routes.json";
const NEXT_PATH: &str = "data/routes.next.json";
const LARGEST_ROUTES: usize = 16 * 1024 * 1024;
const SEND_TIME: Duration = Duration::from_secs(10);

#[derive(Serialize)]
pub struct Status {
    challenge: String,
    signature: String,
}

impl Status {
    fn new(secret: &Secret, routes: &str) -> Result<Self> {
        let mut challenge = [0; 16];
        rand::fill(&mut challenge).map_err(|error| error.to_string())?;
        Ok(Self {
            challenge: to_hex(&challenge),
            signature: to_hex(&secret.derive(routes)),
        })
    }
}

pub async fn load(secret: &Secret) -> Result<(Option<Table>, Mutex<Status>)> {
    let saved = fs::read_to_string(PATH).await.unwrap_or_default();
    let table = serde_json::from_str(&saved).ok();
    Ok((table, Mutex::new(Status::new(secret, &saved)?)))
}

async fn save(routes: &str) -> Result<()> {
    fs::write(NEXT_PATH, routes).await?;
    fs::rename(NEXT_PATH, PATH).await?;
    Ok(())
}

pub async fn describe(relay: &Relay) -> Result<Response<Body>> {
    let status = serde_json::to_string(&*relay.status.lock().await)?;
    Ok(Response::new(to_body(status)))
}

pub async fn accept(relay: &Arc<Relay>, request: Request<Incoming>) -> Result<Response<Body>> {
    let mut status = relay.status.lock().await;
    let proof = request.headers().get(AUTHORIZATION);
    let proof = proof.ok_or("It has no proof")?.to_str()?;
    let expected = format!("routes {}", status.challenge);
    if !relay.secret.has_signed(&expected, proof) {
        return Err("Only Folium can send routes".into());
    }
    let sealed = Limited::new(request.into_body(), LARGEST_ROUTES).collect();
    let sealed = timeout(SEND_TIME, sealed).await??.to_bytes();
    let routes = relay.secret.open_routes(&status.challenge, &sealed)?;
    let routes = String::from_utf8(routes)?;
    let moved = relay.routes.replace(serde_json::from_str(&routes)?);
    *status = Status::new(&relay.secret, &routes)?;
    for name in moved {
        if let Some(tunnel) = relay.routes.get(&name) {
            relay.certificates.share(&name, &tunnel);
        }
    }
    if let Err(error) = save(&routes).await {
        eprintln!("Couldn’t save the routes: {error}");
    }
    Ok(Response::new(to_body("")))
}
