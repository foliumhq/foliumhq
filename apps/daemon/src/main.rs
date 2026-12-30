mod app_logs;
mod connection;
mod containers;
mod folium;
mod gateway;
mod jobs;
mod link;
mod mesh;
mod protocol;
mod proxy;
mod register;

use std::{env, error::Error, sync::Arc, time::Duration};

use bollard::Docker;
use tokio::sync::{Mutex, watch};

type Result<T> = std::result::Result<T, Box<dyn Error + Send + Sync>>;

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<()> {
    let url = env::var("FOLIUM_URL")?;
    let state_dir = env::var("FOLIUM_STATE").unwrap_or("/var/lib/folium".into());
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    let credential = register::load_credential(&url, &state_dir)?;
    let folium = folium::Folium { url, credential };
    let saved = mesh::Saved::load(&state_dir)?;
    let public_key = saved.key.get_public().to_base64();
    let desired = watch::Sender::new(saved.desired);
    tokio::spawn(mesh::keep_applied(saved.key, desired.subscribe()));
    tokio::spawn(mesh::keep_saved(state_dir, desired.subscribe()));
    let docker = Docker::connect_with_local_defaults()?;
    tokio::spawn(gateway::keep_running(docker, desired.subscribe()));

    let proxy = Arc::new(Mutex::new(proxy::Proxy::default()));
    loop {
        if let Err(error) = connection::run(&folium, &public_key, &desired, &proxy).await {
            eprintln!("Disconnected from Folium: {error}");
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
}
