use aws_lc_rs::{
    aead::{AES_256_GCM, Aad, LessSafeKey, NONCE_LEN, Nonce, UnboundKey},
    hmac::{HMAC_SHA256, Key, sign, verify},
};

use crate::Result;

pub struct Secret(Key);

pub fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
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

    pub fn read_server_id(&self, token: &str) -> Result<String> {
        let (signature, server_id) = token.split_once('.').ok_or("It has no signature")?;
        if !self.has_signed(&format!("server {server_id}"), signature) {
            return Err("Folium didn’t sign its token".into());
        }
        Ok(server_id.into())
    }

    pub fn open_routes(&self, challenge: &str, sealed: &[u8]) -> Result<Vec<u8>> {
        let (nonce, sealed) = sealed
            .split_first_chunk::<NONCE_LEN>()
            .ok_or("The routes are empty")?;
        let key = UnboundKey::new(&AES_256_GCM, &self.derive("routes"));
        let key = LessSafeKey::new(key.map_err(|error| error.to_string())?);
        let nonce = Nonce::assume_unique_for_key(*nonce);
        let mut sealed = sealed.to_vec();
        let opened = key.open_in_place(nonce, Aad::from(challenge), &mut sealed);
        Ok(opened
            .map_err(|_| "Folium didn’t send these routes")?
            .to_vec())
    }
}

#[cfg(test)]
mod tests {
    use super::{Secret, from_hex};

    const TOKEN: &str = "f6caeeae07920fd26eb21be6c86a184a02d3e4cd2284a754add2b7d9dc011127.home";
    const ROUTES: &str = "baf015dfcaac89b4ce39a1c9262a044ff97b179f6ba42a950b96483d86e5d0da2c72196ca5e9252e50d23c6d14698d";

    #[test]
    fn a_server_can_only_use_the_token_folium_gave_it() {
        let secret = Secret::new("test");
        assert_eq!(secret.read_server_id(TOKEN).ok(), Some("home".into()));
        let forged = TOKEN.replace("home", "bank");
        assert!(secret.read_server_id(&forged).is_err());
    }

    #[test]
    fn routes_from_folium_open_once() {
        let secret = Secret::new("test");
        let sealed = from_hex(ROUTES).unwrap_or_default();
        let routes = secret.open_routes("once", &sealed).ok();
        assert_eq!(routes, Some(br#"{"shop.com":"home"}"#.to_vec()));
        assert!(secret.open_routes("again", &sealed).is_err());
    }
}
