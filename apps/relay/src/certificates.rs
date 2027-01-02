use std::{
    collections::HashMap,
    env,
    sync::Arc,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use aws_lc_rs::{
    aead::{Aad, CHACHA20_POLY1305, LessSafeKey, NONCE_LEN, Nonce, UnboundKey},
    agreement::{ECDH_P256, PrivateKey},
    digest::{SHA256, digest},
    encoding::{AsDer, Pkcs8V1Der},
    rand::{SecureRandom, SystemRandom},
};
use base64::{Engine, prelude::BASE64_URL_SAFE_NO_PAD as URL_SAFE_NO_PAD};
use instant_acme::{
    Account, AuthorizationStatus, ChallengeType, Identifier, Key, NewOrder, OrderStatus,
    RetryPolicy,
};
use parking_lot::Mutex;
use rustls::{
    crypto::aws_lc_rs::sign::any_supported_type,
    pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer, pem::PemObject},
    server::{ClientHello, ResolvesServerCert},
    sign::CertifiedKey,
};
use tokio::{sync::OnceCell, time::sleep};
use x509_parser::parse_x509_certificate;

use crate::{Result, secret::Secret, tunnel::Tunnel};

const FIRST_RETRY: Duration = Duration::from_secs(60);
const LONGEST_RETRY: Duration = Duration::from_secs(60 * 60);
const SHARE_RETRIES: [u64; 5] = [0, 1, 2, 4, 8];

struct Certificate {
    key: Arc<CertifiedKey>,
    pem: String,
    renews_at: SystemTime,
    expires_at: SystemTime,
}

impl Certificate {
    fn read(pem: String) -> Result<Self> {
        let chain: Vec<_> =
            CertificateDer::pem_slice_iter(pem.as_bytes()).collect::<Result<_, _>>()?;
        let key = any_supported_type(&PrivateKeyDer::from_pem_slice(pem.as_bytes())?)?;
        let first = chain.first().ok_or("The certificate is empty")?;
        let (_, details) = parse_x509_certificate(first)?;
        let to_seconds = |seconds: i64| Duration::from_secs(seconds.max(0) as u64);
        let starts = to_seconds(details.validity().not_before.timestamp());
        let ends = to_seconds(details.validity().not_after.timestamp());
        Ok(Self {
            renews_at: UNIX_EPOCH + ends - ends.saturating_sub(starts) / 3,
            expires_at: UNIX_EPOCH + ends,
            key: Arc::new(CertifiedKey::new(chain, key)),
            pem,
        })
    }
}

#[derive(Default)]
struct Attempts {
    failed: u32,
    retries_at: Option<Instant>,
}

#[derive(Default)]
struct Slot {
    current: Mutex<Option<Arc<Certificate>>>,
    attempts: tokio::sync::Mutex<Attempts>,
}

impl Slot {
    fn get(&self) -> Option<Arc<Certificate>> {
        let current = self.current.lock().clone();
        current.filter(|certificate| certificate.expires_at > SystemTime::now())
    }

    fn is_fresh(&self) -> bool {
        self.get()
            .is_some_and(|certificate| certificate.renews_at > SystemTime::now())
    }
}

fn get_account_key(secret: &Secret) -> Result<(PrivatePkcs8KeyDer<'static>, String)> {
    let key = PrivateKey::from_private_key(&ECDH_P256, &secret.derive("certificate account"))?;
    let public_key = key.compute_public_key()?;
    let point = public_key.as_ref().get(1..).ok_or("The key is empty")?;
    let (x, y) = point.split_at(point.len() / 2);
    let (x, y) = (URL_SAFE_NO_PAD.encode(x), URL_SAFE_NO_PAD.encode(y));
    let described = format!(r#"{{"crv":"P-256","kty":"EC","x":"{x}","y":"{y}"}}"#);
    let proof = URL_SAFE_NO_PAD.encode(digest(&SHA256, described.as_bytes()));
    let key: Pkcs8V1Der = key.as_der()?;
    Ok((key.as_ref().to_vec().into(), proof))
}

pub struct Certificates {
    slots: Mutex<HashMap<String, Arc<Slot>>>,
    account_key: PrivatePkcs8KeyDer<'static>,
    account_proof: String,
    account: OnceCell<Account>,
    directory: String,
    sealing_key: LessSafeKey,
}

impl std::fmt::Debug for Certificates {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("Certificates")
    }
}

impl ResolvesServerCert for Certificates {
    fn resolve(&self, hello: ClientHello<'_>) -> Option<Arc<CertifiedKey>> {
        self.get(&hello.server_name()?.to_ascii_lowercase())
    }
}

impl Certificates {
    pub fn new(secret: &Secret, directory: String) -> Result<Self> {
        let (account_key, account_proof) = get_account_key(secret)?;
        let sealing_key = secret.derive("certificate storage");
        let sealing_key = UnboundKey::new(&CHACHA20_POLY1305, &sealing_key);
        Ok(Self {
            slots: Mutex::default(),
            account_key,
            account_proof,
            account: OnceCell::new(),
            directory,
            sealing_key: LessSafeKey::new(sealing_key.map_err(|error| error.to_string())?),
        })
    }

    pub fn prove(&self, token: &str) -> Option<String> {
        let is_token = |letter: char| letter.is_ascii_alphanumeric() || "-_".contains(letter);
        let proof = format!("{token}.{}", self.account_proof);
        token.chars().all(is_token).then_some(proof)
    }

    pub fn get(&self, domain: &str) -> Option<Arc<CertifiedKey>> {
        Some(self.get_slot(domain).get()?.key.clone())
    }

    fn get_slot(&self, domain: &str) -> Arc<Slot> {
        self.slots.lock().entry(domain.into()).or_default().clone()
    }

    pub async fn prepare(
        self: &Arc<Self>,
        domain: &str,
        tunnel: Option<Arc<Tunnel>>,
    ) -> Result<()> {
        let slot = self.get_slot(domain);
        if slot.is_fresh() {
            return Ok(());
        }
        let is_usable = slot.get().is_some();
        let Some(tunnel) = tunnel else {
            return is_usable
                .then_some(())
                .ok_or("Its server is disconnected".into());
        };
        let certificates = self.clone();
        let domain = domain.to_string();
        let renewing = tokio::spawn(async move {
            let renewed = certificates.renew(&slot, &domain, &tunnel).await;
            if let Err(error) = &renewed {
                eprintln!("Couldn’t get a certificate for {domain}: {error}");
            }
            renewed
        });
        if is_usable {
            return Ok(());
        }
        renewing.await?
    }

    async fn renew(&self, slot: &Slot, domain: &str, tunnel: &Tunnel) -> Result<()> {
        let mut attempts = slot.attempts.lock().await;
        if slot.is_fresh() {
            return Ok(());
        }
        if let Ok(saved) = self.load(domain, tunnel).await {
            *slot.current.lock() = Some(Arc::new(saved));
        }
        let is_waiting = attempts
            .retries_at
            .is_some_and(|retry| retry > Instant::now());
        if slot.is_fresh() || (is_waiting && slot.get().is_some()) {
            return Ok(());
        }
        if is_waiting {
            return Err("The last try failed, and it’s too early for another".into());
        }
        match self.order(domain).await {
            Ok(certificate) => {
                *attempts = Attempts::default();
                let sealed = self.seal(domain, &certificate.pem)?;
                *slot.current.lock() = Some(Arc::new(certificate));
                tunnel.save_certificate(domain, sealed).await
            }
            Err(error) => {
                let wait = FIRST_RETRY.saturating_mul(4u32.saturating_pow(attempts.failed));
                attempts.failed += 1;
                attempts.retries_at = Some(Instant::now() + wait.min(LONGEST_RETRY));
                slot.get().map(|_| ()).ok_or(error)
            }
        }
    }

    pub fn share(&self, domain: &str, tunnel: &Arc<Tunnel>) {
        let slot = self.slots.lock().get(domain).cloned();
        let Some(certificate) = slot.and_then(|slot| slot.get()) else {
            return;
        };
        let Ok(sealed) = self.seal(domain, &certificate.pem) else {
            return;
        };
        let (domain, tunnel) = (domain.to_string(), tunnel.clone());
        tokio::spawn(async move {
            for wait in SHARE_RETRIES {
                sleep(Duration::from_secs(wait)).await;
                let saved = tunnel.save_certificate(&domain, sealed.clone()).await;
                if saved.is_ok() {
                    return;
                }
            }
        });
    }

    async fn load(&self, domain: &str, tunnel: &Tunnel) -> Result<Certificate> {
        let sealed = tunnel.load_certificate(domain).await?;
        Certificate::read(self.open(domain, &sealed)?)
    }

    fn seal(&self, domain: &str, pem: &str) -> Result<Vec<u8>> {
        let mut nonce = [0; NONCE_LEN];
        let filled = SystemRandom::new().fill(&mut nonce);
        filled.map_err(|error| error.to_string())?;
        let mut sealed = pem.as_bytes().to_vec();
        let nonce_used = Nonce::assume_unique_for_key(nonce);
        let sealing =
            self.sealing_key
                .seal_in_place_append_tag(nonce_used, Aad::from(domain), &mut sealed);
        sealing.map_err(|error| error.to_string())?;
        Ok([&nonce, sealed.as_slice()].concat())
    }

    fn open(&self, domain: &str, sealed: &[u8]) -> Result<String> {
        let (nonce, sealed) = sealed
            .split_first_chunk::<NONCE_LEN>()
            .ok_or("The saved certificate is empty")?;
        let mut sealed = sealed.to_vec();
        let opened = self.sealing_key.open_in_place(
            Nonce::assume_unique_for_key(*nonce),
            Aad::from(domain),
            &mut sealed,
        );
        let opened = opened.map_err(|_| "Someone changed the saved certificate")?;
        Ok(String::from_utf8(opened.to_vec())?)
    }

    async fn get_account(&self) -> Result<Account> {
        let builder = match env::var("ACME_ROOT") {
            Ok(path) => Account::builder_with_root(path),
            Err(_) => Account::builder(),
        };
        let key = self.account_key.clone_key();
        let account = (Key::from_pkcs8_der(key.clone_key())?, key.into());
        let directory = self.directory.clone();
        Ok(builder?.create_from_key(account, directory).await?.0)
    }

    async fn order(&self, domain: &str) -> Result<Certificate> {
        let account = self.account.get_or_try_init(|| self.get_account()).await?;
        let names = [Identifier::Dns(domain.into())];
        let mut order = account.new_order(&NewOrder::new(&names)).await?;
        let mut authorizations = order.authorizations();
        while let Some(authorization) = authorizations.next().await {
            let mut authorization = authorization?;
            if authorization.status == AuthorizationStatus::Valid {
                continue;
            }
            let challenge = authorization.challenge(ChallengeType::Http01);
            let mut challenge = challenge.ok_or("There’s no HTTP challenge")?;
            challenge.set_ready().await?;
        }
        if order.poll_ready(&RetryPolicy::default()).await? != OrderStatus::Ready {
            return Err("The certificate authority couldn’t reach this relay on the domain".into());
        }
        let key = order.finalize().await?;
        let chain = order.poll_certificate(&RetryPolicy::default()).await?;
        Certificate::read(key + &chain)
    }
}
