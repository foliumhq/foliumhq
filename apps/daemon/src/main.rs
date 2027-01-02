mod app_logs;
mod check;
mod connection;
mod containers;
mod discovery;
mod file_requests;
mod folium;
mod image_files;
mod link;
mod mesh;
mod peers;
mod protocol;
mod proxy;
mod queries;
mod register;
mod relay_key;
mod served;
mod tunnel;
mod visitor_ips;
mod volumes;

use std::{env, error::Error, process::ExitCode, sync::Arc, time::Duration};

use nix::sys::resource::{Resource, getrlimit, setrlimit};
use tokio::sync::{Mutex, watch};

type Result<T, E = Box<dyn Error + Send + Sync>> = std::result::Result<T, E>;

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<ExitCode> {
    let url = env::var("FOLIUM_URL")?;
    let state_dir = env::var("FOLIUM_STATE").unwrap_or("/var/lib/folium".into());
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let (_, most_files) = getrlimit(Resource::RLIMIT_NOFILE)?;
    setrlimit(Resource::RLIMIT_NOFILE, most_files, most_files)?;
    let mut arguments = env::args().skip(1);
    if arguments.next().is_some_and(|command| command == "check") {
        let servers: Vec<String> = arguments.collect();
        return Ok(check::run(&url, &state_dir, &servers));
    }
    let credential = register::load_credential(&url, &state_dir)?;
    tokio::spawn(file_requests::keep_answered(
        url.clone(),
        credential.clone(),
    ));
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
    let discovered = watch::Sender::new(None);
    let links = watch::Sender::new(None);
    let mesh_reports = [discovered.subscribe(), links.subscribe()];
    tokio::spawn(discovery::keep_discovered(
        public_key,
        desired.subscribe(),
        discovered,
    ));
    tokio::spawn(peers::keep_connected(desired.subscribe(), links));

    let proxy = Arc::new(Mutex::new(proxy::Proxy::default()));
    loop {
        if let Err(error) = connection::run(&folium, &mesh_reports, &desired, &proxy).await {
            eprintln!("Disconnected from Folium: {error}");
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
}
