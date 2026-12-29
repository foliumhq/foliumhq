use std::{
    env, fs,
    io::{Read, Write},
    os::unix::fs::OpenOptionsExt,
    path::Path,
};

use sysinfo::System;

use crate::{Result, protocol::ProtocolRegistration};

fn load_pending(path: &Path) -> Result<String> {
    if let Ok(credential) = fs::read_to_string(path)
        && credential.len() == 48
    {
        return Ok(credential);
    }
    let mut bytes = [0; 24];
    fs::File::open("/dev/urandom")?.read_exact(&mut bytes)?;
    let credential: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
    fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(0o600)
        .open(path)?
        .write_all(credential.as_bytes())?;
    Ok(credential)
}

pub fn load_credential(url: &str, state_dir: &str) -> Result<String> {
    let path = Path::new(state_dir).join("credential");
    if let Ok(credential) = fs::read_to_string(&path) {
        return Ok(credential);
    }

    fs::create_dir_all(state_dir)?;
    let pending_path = Path::new(state_dir).join("credential.pending");
    let credential = load_pending(&pending_path)?;
    let mut system = System::new().map_err(|error| error.to_string())?;
    system.refresh_memory();
    system.refresh_cpu_all();
    let registration = ProtocolRegistration {
        token: env::var("FOLIUM_TOKEN")?,
        credential: credential.clone(),
        vendor: fs::read_to_string("/sys/class/dmi/id/sys_vendor")
            .ok()
            .map(|vendor| vendor.trim().into()),
        hostname: System::host_name().unwrap_or("server".into()),
        cpus: system.cpus().len() as i64,
        memory_megabytes: (system.total_memory() / 1024 / 1024) as i64,
    };
    ureq::post(format!("{url}/api/daemon/register")).send_json(&registration)?;
    fs::rename(pending_path, path)?;
    Ok(credential)
}
