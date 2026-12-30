mod app_logs;
mod connection;
mod containers;
mod folium;
mod link;
mod mesh;
mod protocol;
mod proxy;
mod register;

use std::{env, error::Error, time::Duration};

use tokio::{sync::watch, task::JoinSet};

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

    let mut applying = JoinSet::new();
    loop {
        let connection = connection::run(&folium, &public_key, &desired, &mut applying);
        if let Err(error) = connection.await {
            eprintln!("Disconnected from Folium: {error}");
        }
        while applying.join_next().await.is_some() {}
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
}
