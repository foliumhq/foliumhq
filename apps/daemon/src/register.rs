use std::{env, fs, io::Write, os::unix::fs::OpenOptionsExt, path::Path};

use sysinfo::System;

use crate::{
    Result,
    protocol::{ProtocolRegistered, ProtocolRegistration},
};

pub fn load_credential(url: &str, state_dir: &str) -> Result<String> {
    let path = Path::new(state_dir).join("credential");
    if let Ok(credential) = fs::read_to_string(&path) {
        return Ok(credential);
    }

    let mut system = System::new().map_err(|error| error.to_string())?;
    system.refresh_memory();
    system.refresh_cpu_all();
    let registration = ProtocolRegistration {
        token: env::var("FOLIUM_TOKEN")?,
        hostname: System::host_name().unwrap_or("server".into()),
        cpus: system.cpus().len() as i64,
        memory_megabytes: (system.total_memory() / 1024 / 1024) as i64,
    };
    let registered: ProtocolRegistered = ureq::post(format!("{url}/api/daemon/register"))
        .send_json(&registration)?
        .body_mut()
        .read_json()?;

    fs::create_dir_all(state_dir)?;
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&path)?
        .write_all(registered.credential.as_bytes())?;
    Ok(registered.credential)
}
