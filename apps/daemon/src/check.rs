use std::{net::UdpSocket, process::ExitCode, time::Duration};

use ureq::Error;

use crate::{
    Result,
    connection::get_public_address,
    discovery,
    protocol::{NetworkCheck, NetworkVerdict},
    register::Identity,
};

pub fn run(url: &str, state_dir: &str, servers: &[String]) -> ExitCode {
    let problem = match check(url, state_dir, servers) {
        Ok(verdict) => verdict.problem,
        Err(error) => {
            eprintln!("Couldn’t check this server’s network, so carrying on: {error}");
            None
        }
    };
    let Some(problem) = problem else {
        return ExitCode::SUCCESS;
    };
    eprintln!("{problem}");
    ExitCode::FAILURE
}

fn check(url: &str, state_dir: &str, servers: &[String]) -> Result<NetworkVerdict> {
    let Identity {
        token,
        hostname,
        vendor,
        previous_credential_hash,
    } = Identity::load(state_dir);
    let fresh = UdpSocket::bind("0.0.0.0:0")?;
    let port = fresh.local_addr()?.port();
    let check = NetworkCheck {
        token,
        hostname,
        vendor,
        previous_credential_hash,
        address: get_public_address(),
        answers: discovery::ask_all(servers, port),
    };
    let answered = ureq::post(format!("{url}/api/daemon/check"))
        .config()
        .timeout_global(Some(Duration::from_secs(30)))
        .build()
        .send_json(&check);
    match answered {
        Ok(mut answer) => Ok(answer.body_mut().read_json()?),
        Err(Error::StatusCode(401)) => Ok(NetworkVerdict {
            problem: Some(
                "This command was already used, or it expired. Copy a new one from Folium".into(),
            ),
        }),
        Err(error) => Err(error.into()),
    }
}
