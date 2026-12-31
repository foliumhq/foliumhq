use aws_lc_rs::hmac::{HMAC_SHA256, Key, sign, verify};
use serde::Deserialize;

use crate::Result;

pub struct Secret(Key);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Claims {
    pub server_id: String,
    pub names: Vec<Claim>,
}

#[derive(Deserialize)]
pub struct Claim {
    pub name: String,
    pub since: u64,
}

fn from_hex(text: &str) -> Option<Vec<u8>> {
    let digits = text.as_bytes().chunks(2);
    digits
        .map(|pair| u8::from_str_radix(std::str::from_utf8(pair).ok()?, 16).ok())
        .collect()
}

impl Secret {
    pub fn new(secret: &str) -> Self {
        Self(Key::new(HMAC_SHA256, secret.as_bytes()))
    }

    pub fn derive(&self, purpose: &str) -> Vec<u8> {
        sign(&self.0, purpose.as_bytes()).as_ref().into()
    }

    pub fn has_signed(&self, text: &str, signature: &str) -> bool {
        let signature = from_hex(signature);
        signature.is_some_and(|signature| verify(&self.0, text.as_bytes(), &signature).is_ok())
    }

    pub fn read_claims(&self, signed: &str) -> Result<Claims> {
        let (signature, claims) = signed
            .split_once('.')
            .ok_or("The claims have no signature")?;
        if !self.has_signed(claims, signature) {
            return Err("Folium didn’t sign these claims".into());
        }
        Ok(serde_json::from_str(claims)?)
    }
}

#[cfg(test)]
mod tests {
    use super::Secret;

    const SIGNED_BY_FOLIUM: &str = r#"d1e99ac7b8bb465f8842bdd56e407203f57b35f69f3a1bee39ff078664a16185.{"serverId":"home","names":[{"name":"shop.com","since":1}]}"#;

    #[test]
    fn only_folium_can_sign_what_a_server_serves() {
        let claims = Secret::new("test").read_claims(SIGNED_BY_FOLIUM);
        let names = claims.map(|claims| (claims.server_id, claims.names[0].name.clone()));
        assert_eq!(names.ok(), Some(("home".into(), "shop.com".into())));

        let forged = SIGNED_BY_FOLIUM.replace("shop.com", "bank.com");
        assert!(Secret::new("test").read_claims(&forged).is_err());
        assert!(Secret::new("other").read_claims(SIGNED_BY_FOLIUM).is_err());
    }
}
