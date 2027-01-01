mod app_logs;
mod connection;
mod containers;
mod folium;
mod link;
mod mesh;
mod protocol;
mod proxy;
mod register;
mod relay_key;
mod served;
mod tunnel;
mod visitor_ips;

use std::{env, error::Error, sync::Arc, time::Duration};

use nix::sys::resource::{Resource, getrlimit, setrlimit};
use tokio::sync::{Mutex, watch};

type Result<T, E = Box<dyn Error + Send + Sync>> = std::result::Result<T, E>;

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<()> {
    let url = env::var("FOLIUM_URL")?;
    let state_dir = env::var("FOLIUM_STATE").unwrap_or("/var/lib/folium".into());
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let (_, most_files) = getrlimit(Resource::RLIMIT_NOFILE)?;
    setrlimit(Resource::RLIMIT_NOFILE, most_files, most_files)?;
    let credential = register::load_credential(&url, &state_dir)?;
    let folium = folium::Folium {
        url,
        credential,
        loading: Arc::default(),
    };
    let saved = mesh::Saved::load(&state_dir)?;
    let public_key = saved.key.get_public().to_base64();
    let desired = watch::Sender::new(saved.desired);
    tokio::spawn(mesh::keep_applied(saved.key, desired.subscribe()));
    tokio::spawn(mesh::keep_saved(state_dir.clone(), desired.subscribe()));
    tunnel::start(state_dir, desired.subscribe())?;

    let proxy = Arc::new(Mutex::new(proxy::Proxy::default()));
    loop {
        if let Err(error) = connection::run(&folium, &public_key, &desired, &proxy).await {
            eprintln!("Disconnected from Folium: {error}");
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
}
