use std::sync::Arc;

use aws_lc_rs::signature::{Ed25519KeyPair, KeyPair};
use rustls::{
    ServerConfig,
    crypto::aws_lc_rs::{Ticketer, default_provider, sign::any_eddsa_type},
    pki_types::{CertificateDer, PrivatePkcs8KeyDer},
    server::{AlwaysResolvesServerRawPublicKeys, ClientHello, ResolvesServerCert},
    sign::CertifiedKey,
    version::TLS13,
};
use tokio_rustls::TlsAcceptor;

use crate::{Result, certificates::Certificates, secret::Secret};

pub const TUNNEL_PROTOCOL: &[u8] = b"folium-tunnel";
const PRIVATE_KEY_PREFIX: &[u8] =
    b"\x30\x2e\x02\x01\x00\x30\x05\x06\x03\x2b\x65\x70\x04\x22\x04\x20";
const PUBLIC_KEY_PREFIX: &[u8] = b"\x30\x2a\x30\x05\x06\x03\x2b\x65\x70\x03\x21\x00";

fn get_identity(secret: &Secret) -> Result<(Vec<u8>, Vec<u8>)> {
    let seed = secret.derive("relay identity");
    let pair = Ed25519KeyPair::from_seed_unchecked(&seed).map_err(|error| error.to_string())?;
    let private_key = [PRIVATE_KEY_PREFIX, &seed].concat();
    let public_key = [PUBLIC_KEY_PREFIX, pair.public_key().as_ref()].concat();
    Ok((private_key, public_key))
}

pub fn accept_tunnels(secret: &Secret) -> Result<TlsAcceptor> {
    let (private_key, public_key) = get_identity(secret)?;
    let private_key = any_eddsa_type(&PrivatePkcs8KeyDer::from(private_key))?;
    let identity = CertifiedKey::new(vec![CertificateDer::from(public_key)], private_key);
    let mut config = ServerConfig::builder_with_provider(Arc::new(default_provider()))
        .with_protocol_versions(&[&TLS13])?
        .with_no_client_auth()
        .with_cert_resolver(Arc::new(AlwaysResolvesServerRawPublicKeys::new(Arc::new(
            identity,
        ))));
    config.alpn_protocols = vec![TUNNEL_PROTOCOL.into()];
    Ok(Arc::new(config).into())
}

pub fn accept_visitors(certificates: Arc<dyn ResolvesServerCert>) -> Result<TlsAcceptor> {
    let mut config = ServerConfig::builder_with_provider(Arc::new(default_provider()))
        .with_safe_default_protocol_versions()?
        .with_no_client_auth()
        .with_cert_resolver(certificates);
    config.alpn_protocols = vec![b"h2".into(), b"http/1.1".into()];
    config.ticketer = Ticketer::new()?;
    Ok(Arc::new(config).into())
}

#[derive(Debug)]
struct HostCertificate {
    certificates: Arc<Certificates>,
    host: String,
}

impl ResolvesServerCert for HostCertificate {
    fn resolve(&self, _: ClientHello<'_>) -> Option<Arc<CertifiedKey>> {
        self.certificates.get(&self.host)
    }
}

pub fn accept_databases(certificates: Arc<Certificates>, host: String) -> Result<TlsAcceptor> {
    let resolver = HostCertificate { certificates, host };
    let mut config = ServerConfig::builder_with_provider(Arc::new(default_provider()))
        .with_safe_default_protocol_versions()?
        .with_no_client_auth()
        .with_cert_resolver(Arc::new(resolver));
    config.alpn_protocols = vec![b"postgresql".into()];
    Ok(Arc::new(config).into())
}

#[cfg(test)]
mod tests {
    use super::get_identity;
    use crate::secret::{Secret, to_hex};

    #[test]
    fn servers_expect_the_key_this_relay_has() {
        let key = get_identity(&Secret::new("test")).map(|(_, public_key)| public_key);
        let key = key.unwrap_or_default();
        assert_eq!(
            to_hex(&key),
            "302a300506032b6570032100b150395dc23c62e6cc00c9d289f61278e587673aaec291490ddbdb4f423c43ff"
        );
    }
}
