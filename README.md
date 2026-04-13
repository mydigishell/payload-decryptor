<div align="center">

# 🔐 Payload Decryptor

**A secure, offline desktop tool to decrypt hybrid RSA + AES-256-GCM encrypted payloads**

[![Made with Tauri](https://img.shields.io/badge/Made%20with-Tauri-24C8D8?logo=tauri&logoColor=white)](https://tauri.app)
[![Rust](https://img.shields.io/badge/Backend-Rust-CE422B?logo=rust&logoColor=white)](https://www.rust-lang.org)
[![React + TypeScript](https://img.shields.io/badge/Frontend-React%20%2B%20TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![Publisher](https://img.shields.io/badge/Publisher-My%20DigiShell-00d4aa)](https://mydigishell.com)

</div>

---

## Overview

Payload Decryptor is a lightweight, fully **offline** desktop application for decrypting hybrid-encrypted envelopes commonly used in secure API communication. It accepts an encrypted JSON envelope, uses your RSA private key to unwrap the AES-256 session key, then decrypts the payload using AES-256-GCM.

All cryptographic operations run locally in **Rust** — no data ever leaves your machine.

---

## Envelope Format

The app expects the following JSON structure:

```json
{
  "key":     "<base64 — RSA-encrypted AES-256 session key>",
  "payload": "<base64 — AES-256-GCM ciphertext>",
  "iv":      "<base64 — 12-byte GCM nonce>",
  "tag":     "<base64 — 16-byte GCM authentication tag>"
}
```

---

## Decryption Flow

```
Encrypted Envelope
       │
       ├─ key ──────► RSA Decrypt (private key) ──► AES-256 session key
       │
       ├─ iv ───────► 12-byte GCM nonce
       ├─ tag ──────► 16-byte GCM auth tag
       │
       └─ payload ──► AES-256-GCM Decrypt(key, iv) + verify(tag) ──► JSON plaintext
```

---

## Features

- **Hybrid decryption** — RSA unwraps the AES key; AES-256-GCM decrypts the payload
- **Three RSA padding modes** — OAEP-SHA256, OAEP-SHA1, PKCS1 v1.5
- **Auto key format detection** — supports both PKCS#8 and PKCS#1 PEM keys
- **File or paste** — load `.pem` / `.key` file or paste PEM directly
- **JSON syntax highlighting** — colour-coded output for instant readability
- **Drag & drop** — drop a JSON file onto the input area
- **Custom title bar** — frameless window with native minimize / maximize / close
- **Fully offline** — zero network calls, all crypto in Rust via `aes-gcm` and `rsa` crates

---

## Tech Stack

| Layer      | Technology                              |
|------------|-----------------------------------------|
| Desktop    | [Tauri v1](https://tauri.app)           |
| Backend    | Rust — `rsa 0.9`, `aes-gcm 0.10`, `base64 0.22` |
| Frontend   | React 18 + TypeScript 5                 |
| Bundler    | Vite 4                                  |

---

## Prerequisites

| Tool        | Version   | Install |
|-------------|-----------|---------|
| Rust        | stable ≥ 1.70 | `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \| sh` |
| Node.js     | ≥ 18      | https://nodejs.org |
| Tauri CLI   | 1.x       | `npm install -g @tauri-apps/cli` |

### Linux — additional system packages (Ubuntu / Debian)

```bash
sudo apt update && sudo apt install -y \
  libwebkit2gtk-4.0-dev build-essential curl wget file \
  libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

### macOS

```bash
xcode-select --install
```

### Windows

Install [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with the **"Desktop development with C++"** workload, then install [WebView2](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) (usually already present on Windows 11).

---

## Development

```bash
# 1. Clone the repo
git clone https://github.com/mydigishell/payload-decryptor.git
cd payload-decryptor

# 2. Install JS dependencies
npm install

# 3. Start dev server with hot-reload
npm run tauri dev
```

> The Vite dev server starts on `http://localhost:5173` and Tauri wraps it in a native window.

---

## Production Build

```bash
npm run tauri build
```

This runs `tsc && vite build` for the frontend, then compiles the Rust backend in release mode and bundles everything into a native installer.

### Output locations

| Platform | Artifact | Path |
|----------|----------|------|
| Windows  | `.msi` installer | `src-tauri/target/release/bundle/msi/` |
| Windows  | `.exe` NSIS installer | `src-tauri/target/release/bundle/nsis/` |
| macOS    | `.dmg` | `src-tauri/target/release/bundle/dmg/` |
| macOS    | `.app` | `src-tauri/target/release/bundle/macos/` |
| Linux    | `.deb` | `src-tauri/target/release/bundle/deb/` |
| Linux    | `.AppImage` | `src-tauri/target/release/bundle/appimage/` |

### Build for a specific target only

```bash
# Windows installer only (run on Windows)
npm run tauri build -- --bundles msi

# Debian package only (run on Linux)
npm run tauri build -- --bundles deb

# macOS dmg only (run on macOS)
npm run tauri build -- --bundles dmg
```

### Debug build (no minification, with source maps)

```bash
npm run tauri build -- --debug
```

---

## RSA Padding Mode Guide

| Mode | Select when your server uses… |
|------|-------------------------------|
| **OAEP-SHA256** *(default)* | Go `crypto/rsa.EncryptOAEP(sha256.New(), ...)` |
| **OAEP-SHA1** | Java `RSA/ECB/OAEPWithSHA-1AndMGF1Padding` |
| **PKCS1 v1.5** | Legacy Node.js `crypto.publicEncrypt` with default padding |

If decryption fails with one mode, try the others — the error message will tell you exactly which step failed.

---

## Supported Private Key Formats

Both formats are auto-detected from the PEM header:

```
-----BEGIN PRIVATE KEY-----          ← PKCS#8  (openssl genpkey)
-----END PRIVATE KEY-----

-----BEGIN RSA PRIVATE KEY-----      ← PKCS#1  (openssl genrsa)
-----END RSA PRIVATE KEY-----
```

---

## Project Structure

```
payload-decryptor/
├── src/                         # React + TypeScript frontend
│   ├── App.tsx                  # Main UI component
│   ├── main.tsx                 # React entry point
│   └── index.css                # Global styles / CSS variables
├── src-tauri/                   # Rust / Tauri backend
│   ├── src/
│   │   └── main.rs              # Tauri commands (decrypt, window controls)
│   ├── icons/                   # App icons (all platforms)
│   ├── Cargo.toml               # Rust dependencies
│   ├── build.rs
│   └── tauri.conf.json          # Tauri + bundle configuration
├── tsconfig.json                # TypeScript config
├── vite.config.ts               # Vite bundler config
├── package.json
└── index.html
```

---

## Security Notes

- The private key is **never written to disk** by the app — it lives only in React state for the duration of the session.
- All crypto is handled by the Rust backend through Tauri's IPC bridge, not in the browser context.
- The app has no network allowlist entries — outbound connections are blocked by Tauri's CSP.

---

## License

MIT © 2026 [My DigiShell](https://mydigishell.com)

---

## Publisher

**My DigiShell** — [mydigishell.com](https://mydigishell.com)

> Building developer tools that respect your privacy.