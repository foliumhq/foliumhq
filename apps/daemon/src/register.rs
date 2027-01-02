use std::{
    env, fs,
    io::{Read, Write},
    os::unix::fs::OpenOptionsExt,
    path::Path,
};

use aws_lc_rs::digest::{SHA256, digest};
use sysinfo::System;

use crate::{Result, protocol::ProtocolRegistration};

pub fn write_private(path: &Path, content: impl AsRef<[u8]>) -> Result<()> {
    fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(0o600)
        .open(path)?
        .write_all(content.as_ref())?;
    Ok(())
}

pub fn replace_private(path: &Path, content: impl AsRef<[u8]>) -> Result<()> {
    let next = path.with_added_extension("next");
    write_private(&next, content)?;
    fs::rename(next, path)?;
    Ok(())
}

fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn load_pending(path: &Path) -> Result<String> {
    if let Ok(credential) = fs::read_to_string(path)
        && credential.len() == 48
    {
        return Ok(credential);
    }
    let mut bytes = [0; 24];
    fs::File::open("/dev/urandom")?.read_exact(&mut bytes)?;
    let credential = to_hex(&bytes);
    write_private(path, &credential)?;
    Ok(credential)
}

const AZURE_ASSET_TAG: &str = "7783-7084-3265-9085-8269-3286-77";

fn read_hardware(name: &str) -> Option<String> {
    let value = fs::read_to_string(Path::new("/sys/class/dmi/id").join(name)).ok()?;
    Some(value.trim().into())
}

fn find_vendor() -> Option<String> {
    if read_hardware("chassis_asset_tag").as_deref() == Some(AZURE_ASSET_TAG) {
        return Some("Azure".into());
    }
    read_hardware("sys_vendor")
}

pub struct Identity {
    pub token: String,
    pub hostname: String,
    pub vendor: Option<String>,
    pub previous_credential_hash: Option<String>,
}

impl Identity {
    pub fn load(state_dir: &str) -> Self {
        let previous = fs::read(Path::new(state_dir).join("credential")).ok();
        Self {
            token: env::var("FOLIUM_TOKEN").unwrap_or_default(),
            hostname: System::host_name().unwrap_or("server".into()),
            vendor: find_vendor(),
            previous_credential_hash: previous
                .map(|credential| to_hex(digest(&SHA256, &credential).as_ref())),
        }
    }
}

pub fn load_credential(url: &str, state_dir: &str) -> Result<String> {
    let path = Path::new(state_dir).join("credential");
    let used_token_path = Path::new(state_dir).join("used-token");
    let Identity {
        token,
        hostname,
        vendor,
        previous_credential_hash,
    } = Identity::load(state_dir);
    let previous = fs::read_to_string(&path).ok();
    let is_token_used = fs::read_to_string(&used_token_path).is_ok_and(|used| used == token);
    if let Some(credential) = &previous
        && is_token_used
    {
        return Ok(credential.clone());
    }

    fs::create_dir_all(state_dir)?;
    let pending_path = Path::new(state_dir).join("credential.pending");
    let pending = load_pending(&pending_path)?;
    let mut system = System::new().map_err(|error| error.to_string())?;
    system.refresh_memory();
    system.refresh_cpu_all();
    let registration = ProtocolRegistration {
        token: token.clone(),
        credential: pending.clone(),
        vendor,
        hostname,
        cpus: system.cpus().len() as i64,
        memory_megabytes: (system.total_memory() / 1024 / 1024) as i64,
        previous_credential_hash,
    };
    let registered = ureq::post(format!("{url}/api/daemon/register")).send_json(&registration);
    let credential = match (registered, previous) {
        (Ok(_), _) => {
            fs::rename(pending_path, path)?;
            pending
        }
        (Err(ureq::Error::StatusCode(401)), Some(previous)) => previous,
        (Err(error), _) => return Err(error.into()),
    };
    fs::write(used_token_path, token)?;
    Ok(credential)
}
