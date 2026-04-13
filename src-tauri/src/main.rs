#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Key, Nonce,
};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use rand::RngCore;
use rsa::{
    pkcs1::{DecodeRsaPrivateKey, DecodeRsaPublicKey},
    pkcs8::{DecodePrivateKey, DecodePublicKey},
    Oaep, Pkcs1v15Encrypt, RsaPrivateKey, RsaPublicKey,
};
use serde::{Deserialize, Serialize};

// ─── Shared types ─────────────────────────────────────────────────────────────

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DecryptRequest {
    encrypted_json: String,
    private_key_pem: String,
    padding: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EncryptRequest {
    payload_json: String,
    public_key_pem: String,
    padding: String,
}

#[derive(Serialize)]
struct DecryptResult {
    success: bool,
    data: String,
    raw: String,
}

#[derive(Serialize)]
struct EncryptResult {
    success: bool,
    envelope: String, // pretty-printed envelope JSON
}

// ─── Key loaders ──────────────────────────────────────────────────────────────

fn load_private_key(pem: &str) -> Result<RsaPrivateKey, String> {
    let t = pem.trim();
    RsaPrivateKey::from_pkcs8_pem(t)
        .or_else(|_| RsaPrivateKey::from_pkcs1_pem(t))
        .map_err(|e| format!("Cannot parse private key (tried PKCS#8 and PKCS#1): {}", e))
}

fn load_public_key(pem: &str) -> Result<RsaPublicKey, String> {
    let t = pem.trim();
    RsaPublicKey::from_public_key_pem(t)          // PKCS#8 SubjectPublicKeyInfo
        .or_else(|_| RsaPublicKey::from_pkcs1_pem(t)) // PKCS#1 RSAPublicKey
        .map_err(|e| format!("Cannot parse public key (tried PKCS#8 and PKCS#1): {}", e))
}

// ─── Decrypt command ──────────────────────────────────────────────────────────

#[tauri::command]
fn decrypt_payload(req: DecryptRequest) -> Result<DecryptResult, String> {
    #[derive(Deserialize)]
    struct Envelope {
        key: String,
        payload: String,
        iv: String,
        tag: String,
    }

    let env: Envelope = serde_json::from_str(req.encrypted_json.trim())
        .map_err(|e| format!("Envelope JSON parse error: {}", e))?;

    let enc_key     = BASE64.decode(env.key.trim())    .map_err(|e| format!("base64 'key': {}",     e))?;
    let enc_payload = BASE64.decode(env.payload.trim()).map_err(|e| format!("base64 'payload': {}", e))?;
    let iv_bytes    = BASE64.decode(env.iv.trim())     .map_err(|e| format!("base64 'iv': {}",      e))?;
    let tag_bytes   = BASE64.decode(env.tag.trim())    .map_err(|e| format!("base64 'tag': {}",     e))?;

    let private_key = load_private_key(&req.private_key_pem)?;

    let aes_key_bytes = rsa_decrypt(&private_key, &enc_key, &req.padding)?;

    if aes_key_bytes.len() != 32 {
        return Err(format!(
            "Unexpected AES key size after RSA decrypt: {} bytes (need 32). Try a different padding mode.",
            aes_key_bytes.len()
        ));
    }
    if iv_bytes.len() != 12 {
        return Err(format!("IV length is {} bytes — AES-GCM requires exactly 12 bytes", iv_bytes.len()));
    }

    let key    = Key::<Aes256Gcm>::from_slice(&aes_key_bytes);
    let cipher = Aes256Gcm::new(key);
    let nonce  = Nonce::from_slice(&iv_bytes);

    let mut ct_with_tag = enc_payload;
    ct_with_tag.extend_from_slice(&tag_bytes);

    let plaintext = cipher
        .decrypt(nonce, ct_with_tag.as_ref())
        .map_err(|_| "AES-GCM authentication failed — data corrupted or wrong key/padding".to_string())?;

    let raw = String::from_utf8(plaintext)
        .map_err(|e| format!("Decrypted bytes are not valid UTF-8: {}", e))?;

    let pretty = serde_json::from_str::<serde_json::Value>(&raw)
        .map(|v| serde_json::to_string_pretty(&v).unwrap_or_else(|_| raw.clone()))
        .unwrap_or_else(|_| raw.clone());

    Ok(DecryptResult { success: true, data: pretty, raw })
}

// ─── Encrypt command ──────────────────────────────────────────────────────────

#[tauri::command]
fn encrypt_payload(req: EncryptRequest) -> Result<EncryptResult, String> {
    // 1. Validate / normalise the input JSON (pretty or compact — both accepted)
    let payload_bytes = {
        let v: serde_json::Value = serde_json::from_str(req.payload_json.trim())
            .map_err(|e| format!("Payload JSON parse error: {}", e))?;
        serde_json::to_vec(&v).map_err(|e| format!("JSON serialise error: {}", e))?
    };

    // 2. Load RSA public key
    let public_key = load_public_key(&req.public_key_pem)?;

    // 3. Generate random 32-byte AES-256 key and 12-byte IV
    let mut aes_key_bytes = [0u8; 32];
    let mut iv_bytes      = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut aes_key_bytes);
    rand::thread_rng().fill_bytes(&mut iv_bytes);

    // 4. AES-256-GCM encrypt the payload
    let key    = Key::<Aes256Gcm>::from_slice(&aes_key_bytes);
    let cipher = Aes256Gcm::new(key);
    let nonce  = Nonce::from_slice(&iv_bytes);

    let ct_with_tag = cipher
        .encrypt(nonce, payload_bytes.as_ref())
        .map_err(|_| "AES-256-GCM encryption failed".to_string())?;

    // aes-gcm appends the 16-byte tag at the end — split them apart
    let tag_offset  = ct_with_tag.len() - 16;
    let ciphertext  = &ct_with_tag[..tag_offset];
    let tag         = &ct_with_tag[tag_offset..];

    // 5. RSA-encrypt the AES key with the public key
    let mut rng = rand::thread_rng();
    let enc_key = rsa_encrypt(&public_key, &aes_key_bytes, &req.padding, &mut rng)?;

    // 6. Build the output envelope
    #[derive(Serialize)]
    struct Envelope {
        key:     String,
        payload: String,
        iv:      String,
        tag:     String,
    }

    let envelope = Envelope {
        key:     BASE64.encode(&enc_key),
        payload: BASE64.encode(ciphertext),
        iv:      BASE64.encode(iv_bytes),
        tag:     BASE64.encode(tag),
    };

    let pretty = serde_json::to_string_pretty(&envelope)
        .map_err(|e| format!("Envelope serialise error: {}", e))?;

    Ok(EncryptResult { success: true, envelope: pretty })
}

// ─── RSA helpers ──────────────────────────────────────────────────────────────

fn rsa_decrypt(key: &RsaPrivateKey, data: &[u8], padding: &str) -> Result<Vec<u8>, String> {
    match padding {
        "OAEP_SHA256" => key.decrypt(Oaep::new::<sha2::Sha256>(), data)
            .map_err(|_| "RSA-OAEP-SHA256 decryption failed — wrong key or padding".to_string()),
        "OAEP_SHA1"   => key.decrypt(Oaep::new::<sha1::Sha1>(), data)
            .map_err(|_| "RSA-OAEP-SHA1 decryption failed — wrong key or padding".to_string()),
        "PKCS1V15"    => key.decrypt(Pkcs1v15Encrypt, data)
            .map_err(|_| "RSA-PKCS1v15 decryption failed — wrong key or padding".to_string()),
        other         => Err(format!("Unknown padding mode: {}", other)),
    }
}

fn rsa_encrypt(
    key: &RsaPublicKey,
    data: &[u8],
    padding: &str,
    rng: &mut (impl rand::CryptoRng + rand::RngCore),
) -> Result<Vec<u8>, String> {
    match padding {
        "OAEP_SHA256" => key.encrypt(rng, Oaep::new::<sha2::Sha256>(), data)
            .map_err(|e| format!("RSA-OAEP-SHA256 encryption failed: {}", e)),
        "OAEP_SHA1"   => key.encrypt(rng, Oaep::new::<sha1::Sha1>(), data)
            .map_err(|e| format!("RSA-OAEP-SHA1 encryption failed: {}", e)),
        "PKCS1V15"    => key.encrypt(rng, Pkcs1v15Encrypt, data)
            .map_err(|e| format!("RSA-PKCS1v15 encryption failed: {}", e)),
        other         => Err(format!("Unknown padding mode: {}", other)),
    }
}

// ─── Window controls ──────────────────────────────────────────────────────────

#[tauri::command]
fn minimize_window(window: tauri::Window) { window.minimize().ok(); }

#[tauri::command]
fn maximize_window(window: tauri::Window) {
    if window.is_maximized().unwrap_or(false) { window.unmaximize().ok(); }
    else                                       { window.maximize().ok(); }
}

#[tauri::command]
fn close_window(window: tauri::Window) { window.close().ok(); }

#[tauri::command]
fn is_maximized(window: tauri::Window) -> bool { window.is_maximized().unwrap_or(false) }

// ─── Entry point ──────────────────────────────────────────────────────────────

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            decrypt_payload,
            encrypt_payload,
            minimize_window,
            maximize_window,
            close_window,
            is_maximized,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}