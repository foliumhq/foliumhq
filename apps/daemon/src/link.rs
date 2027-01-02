use std::{
    fs::{self, File},
    path::Path,
    process::Command,
    thread,
};

use nix::sched::{CloneFlags, setns};
use wireguard_control::{Backend, Device, DeviceUpdate, InterfaceName, Key};

use crate::{
    Result,
    protocol::{Mesh, PrivateNetwork},
};

pub const NAMESPACE: &str = "folium";
pub const LINK: &str = "folium";
pub const LISTEN_PORT: u16 = 51_840;
const EVERYONE: &str = "00:00:00:00:00:00";
const SKIPS_BRIDGE: &str = "01:80:c2:00:00:00/ff:ff:ff:ff:ff:f0";
pub const MTU: &str = "1300";

pub fn get_bridge(number: i64) -> String {
    format!("folium-{number}")
}

fn get_tunnel(number: i64) -> String {
    format!("folium-{number}-vx")
}

pub fn run(program: &str, arguments: &str) -> Result<String> {
    let output = Command::new(program)
        .args(arguments.split_whitespace())
        .output()
        .map_err(|error| format!("{program}: {error}"))?;
    if !output.status.success() {
        let reason = String::from_utf8_lossy(&output.stderr);
        return Err(format!("{program} {arguments}: {}", reason.trim()).into());
    }
    Ok(String::from_utf8_lossy(&output.stdout).into())
}

fn ip(arguments: &str) -> Result<String> {
    run("ip", arguments)
}

fn has_interface(name: &str) -> bool {
    Path::new("/sys/class/net").join(name).exists()
}

pub fn remove() -> Result<()> {
    if Path::new("/run/netns").join(NAMESPACE).exists() {
        ip(&format!("netns delete {NAMESPACE}"))?;
    }
    Ok(())
}

pub fn remove_tunnel(number: i64) -> Result<()> {
    let tunnel = get_tunnel(number);
    if has_interface(&tunnel) {
        ip(&format!("link delete {tunnel}"))?;
    }
    Ok(())
}

pub fn apply(mesh: &Mesh, key: &Key) -> Result<()> {
    if ip(&format!("-n {NAMESPACE} link show lo")).is_err() {
        remove()?;
        ip(&format!("netns add {NAMESPACE}"))?;
    }
    if ip(&format!("-n {NAMESPACE} link show {LINK}")).is_err() {
        if !has_interface(LINK) {
            ip(&format!("link add {LINK} type wireguard"))?;
        }
        ip(&format!("link set {LINK} netns {NAMESPACE}"))?;
    }
    let address = &mesh.address;
    ip(&format!(
        "-n {NAMESPACE} address replace {address}/8 dev {LINK}"
    ))?;
    ip(&format!("-n {NAMESPACE} link set {LINK} up"))?;

    let key = key.clone();
    let setting = thread::spawn(move || set_key(&key));
    setting
        .join()
        .map_err(|_| "Setting this server’s key crashed")??;

    for network in &mesh.networks {
        if let Err(error) = ensure_tunnel(mesh, network) {
            eprintln!("Couldn’t connect {}: {error}", get_bridge(network.number));
        }
    }
    Ok(())
}

fn set_key(key: &Key) -> Result<()> {
    let namespace = File::open(Path::new("/run/netns").join(NAMESPACE))?;
    setns(namespace, CloneFlags::CLONE_NEWNET)?;
    fs::write("/proc/sys/net/ipv4/ip_forward", "0")?;
    let link: InterfaceName = LINK.parse()?;
    let device = Device::get(&link, Backend::Kernel)?;

    let mut update = DeviceUpdate::new();
    if device.private_key.as_ref() != Some(key) {
        update = update.set_private_key(key.clone());
    }
    if device.listen_port != Some(LISTEN_PORT) {
        update = update.set_listen_port(LISTEN_PORT);
    }
    update.apply(&link, Backend::Kernel)?;
    Ok(())
}

fn drop_incoming(interface: &str, frames: &str) -> Result<()> {
    let filters = run("tc", &format!("filter show dev {interface} ingress"));
    if filters.is_ok_and(|filters| filters.contains("action drop")) {
        return Ok(());
    }
    run("tc", &format!("qdisc replace dev {interface} clsact"))?;
    run(
        "tc",
        &format!("filter replace dev {interface} ingress pref 1 handle 1 {frames} action drop"),
    )?;
    Ok(())
}

fn ensure_tunnel(mesh: &Mesh, network: &PrivateNetwork) -> Result<()> {
    let number = network.number;
    let bridge = get_bridge(number);
    let tunnel = get_tunnel(number);
    drop_incoming(&bridge, "matchall")?;
    if !has_interface(&tunnel) {
        let address = &mesh.address;
        if ip(&format!("-n {NAMESPACE} link show {tunnel}")).is_err() {
            ip(&format!(
                "-n {NAMESPACE} link add {tunnel} mtu {MTU} type vxlan id {number} dstport 4789 local {address}"
            ))?;
        }
        ip(&format!("-n {NAMESPACE} link set {tunnel} netns 1"))?;
    }
    drop_incoming(&tunnel, &format!("flower dst_mac {SKIPS_BRIDGE}"))?;
    ip(&format!("link set {tunnel} master {bridge} up"))?;

    let table = run("bridge", &format!("fdb show dev {tunnel}"))?;
    let known: Vec<&str> = table
        .lines()
        .filter_map(|line| line.strip_prefix(EVERYONE)?.split_whitespace().nth(1))
        .collect();
    let wanted: Vec<&str> = network.peers.iter().map(String::as_str).collect();
    for address in known.iter().filter(|address| !wanted.contains(address)) {
        run(
            "bridge",
            &format!("fdb delete {EVERYONE} dev {tunnel} dst {address}"),
        )?;
    }
    for address in wanted.iter().filter(|address| !known.contains(address)) {
        run(
            "bridge",
            &format!("fdb append {EVERYONE} dev {tunnel} dst {address}"),
        )?;
    }
    Ok(())
}
