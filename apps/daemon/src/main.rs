mod app_logs;
mod connection;
mod containers;
mod folium;
mod protocol;
mod proxy;
mod register;

use std::{env, error::Error, time::Duration};

type Result<T> = std::result::Result<T, Box<dyn Error + Send + Sync>>;

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<()> {
    let url = env::var("FOLIUM_URL")?;
    let state_dir = env::var("FOLIUM_STATE").unwrap_or("/var/lib/folium".into());
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    let credential = register::load_credential(&url, &state_dir)?;
    let folium = folium::Folium { url, credential };

    loop {
        if let Err(error) = connection::run(&folium).await {
            eprintln!("Disconnected from Folium: {error}");
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
}
