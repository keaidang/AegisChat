# AegisChat

> AegisChat (formerly NodeCrypt) is a fork of this end-to-end encrypted chat system, adding an optional **post-quantum mode**. The 🛡 toggle enables X25519 + ML-KEM-768 hybrid key exchange per room; the default stays classical E2EE with zero regression. Enabling it prompts all members to re-negotiate in place (with the overhead clearly stated), and the server **cannot silently downgrade**.

🌐 **[中文版 README](README.md)**

## 🚀 Deployment Instructions

### Method 1: One-Click Deploy to Cloudflare Workers

Click the button below for one-click deployment to Cloudflare Workers:
[![Deploy to Cloudflare Workers](https://deploy.workers.cloudflare.com/button?projectName=AegisChat)](https://deploy.workers.cloudflare.com/?url=https://github.com/keaidang/AegisChat)
> Note: This method creates a new project from this repository. Future updates will not be automatically synchronized; redeploy to update.

### Method 2: Connect Your Own Repository (Recommended for Long-term Maintenance)
1. Fork this project to your own GitHub account (or clone it into a repository you control).
2. Open the Cloudflare Workers console, select "Import from GitHub," and choose your repository for deployment.
> Cloudflare redeploys automatically whenever you push to your repository. To pick up upstream AegisChat updates, sync your fork manually (e.g. GitHub's "Sync fork" button) and the redeploy will follow.

### Method 3: Docker One-Click Deployment (Recommended for Self-hosting)

```bash
# Build from source (no official prebuilt image is published for AegisChat):
git clone https://github.com/keaidang/AegisChat.git && cd AegisChat
docker build -t aegischat .
docker run -d --name aegischat -p 80:80 aegischat
```

Access http://localhost:80

### Method 4: Local Development Deployment
After cloning the project and installing dependencies, use `npm run dev` to start the development server.
Use `npm run deploy` to deploy to Cloudflare Workers.

## 📝 Project Introduction

AegisChat is a truly end-to-end encrypted (E2EE) chat system with a complete zero-knowledge architecture: servers, network intermediaries, and even system administrators cannot access any plaintext message content. All encryption and decryption happens locally on the client, and the server acts only as a **blind relay** — no database, no message history.

On top of that, AegisChat offers **two security levels**, switchable per room:

- **Classical mode (default)**: Curve25519 end-to-end key agreement + XChaCha20-Poly1305 AEAD for message bodies. Works out of the box with zero extra overhead.
- **🛡 Post-quantum mode (optional)**: layers **X25519 + ML-KEM-768 hybrid key agreement** (the NIST-standardized post-quantum KEM) on top of the classical base, defending against "harvest-now, decrypt-later (HNDL)" attacks. Enabling it requires all members to re-negotiate in place, and the server **cannot silently downgrade**.
- **🔥 Ephemeral Messaging (Burn-after-Reading, Recall & Purge-on-Leave)**:
  - **1–10s Burn-after-reading**: Long-press (≥ 420ms) or right-click the Send button to arm a `1–10s` countdown for text, images, and files. The timer starts **only after the recipient views the message** (with background-tab resume expiry handling), notifications mask the body (`[Burn-after-reading message]`), and expired items are purged from chat history, DOM, and `fileTransfers`.
  - **One-click recall (`recall_all`)**: Click **Recall** in the room header to wipe all messages and files you sent in that room across all connected peers (including in-flight chunked transfers and peers in PQ-only rooms).
  - **Purge on leave**: When a peer leaves or disconnects, their sent messages and file transfer caches in that room are automatically destroyed.

### System Architecture
- **Frontend**: ES6+ modular JavaScript, no framework; the post-quantum module is lazily loaded (never downloaded if disabled)
- **Backend**: Cloudflare Workers + Durable Objects (Workers natively support ML-KEM / ML-DSA)
- **Communication**: Real-time bidirectional WebSocket communication
- **Build**: Vite modern build tool

## 🛡 Post-Quantum Encryption (Optional Mode)

**The problem it solves**: Today's elliptic-curve key agreements (Curve25519 / P-384 ECDH) and RSA authentication are broken by **Shor's algorithm** on a sufficiently powerful quantum computer. An attacker can **record your encrypted traffic now** and decrypt it in bulk once quantum machines arrive — this is **Harvest-Now-Decrypt-Later (HNDL)**. AegisChat's post-quantum mode is built for exactly these "high-value, must-stay-secret-for-years" conversations.

**What it does**:
- Each peer's session key is derived from a **hybrid** of `X25519 (classical fallback) + ML-KEM-768 (quantum-resistant)`. Even if one is broken in the future, the other still protects you — security only goes up, never down.
- Key derivation uses standard **HKDF** (binding the room, both ephemeral keys, and room password into the derivation), end-to-end messages use **XChaCha20-Poly1305 AEAD** (tamper-evident, with directional AAD and replay sequence numbers), and the relay channel uses **AES-256-GCM**.
- The negotiated suite is **bound into the key**: any handshake result below a peer's recorded security floor makes the derived keys mismatch and decryption fail outright — so a downgrade is not silently allowed, it breaks the session.

**Why it is opt-in (the cost)**: Browsers don't yet natively support post-quantum algorithms, so an enabling client downloads a one-time ~0.6–1 MB WebAssembly crypto module, handshake public keys grow from 32 B to ~1.2 KB (~30× wire size), and each peer spends a few extra ms of CPU during handshake. That's why the mode is **off by default and enabled per room**; the vast majority of users stay on the zero-overhead classical mode.

**Scope note**: the post-quantum mode protects the **long-term confidentiality of message bodies**. It does not remove metadata exposure (who is in which room, who you DM, message sizes/timing) to traffic analysis, and it does not retroactively protect messages sent before you switched it on.



## 🔐 Zero-Knowledge Architecture Design

### Core Principles
- **Server Blind Relay**: The server can never decrypt message content, only responsible for encrypted data relay
- **No Database Storage**: The system does not use any persistent storage; all data exists only temporarily in memory
- **End-to-End Encryption**: Messages are encrypted from sender to receiver throughout the entire process; no intermediary can decrypt them
- **Forward Secrecy**: Even if keys are compromised, historical messages cannot be decrypted because there are no historical messages at all
- **Anonymous Communication**: Users do not need to register real identities; supports temporary anonymous chat
- **Rich Experience**: Support for sending images and files, with optional themes and languages

### Privacy Protection Mechanisms

- **Real-time Member Notifications**: The room online list is completely transparent; any member joining or leaving will notify all members in real-time
- **No Historical Messages**: Newly joined users cannot see any historical chat records
- **Private Chat Encryption**: Clicking on a user's avatar can initiate end-to-end encrypted private conversations that are completely invisible to other room members

### Room Password Mechanism

Room passwords are stretched via **PBKDF2-HMAC-SHA256 (300,000 iterations, salted with the room hash)** and mixed into end-to-end key derivation:
- Classical mode: `Final Shared Key = ECDH_Shared_Key XOR PBKDF2(Room Password, Room Hash)`
- Post-quantum mode: the derived password factor is also mixed into the HKDF IKM (`X25519 || ML-KEM shared secrets || PBKDF2(Room Password)`)

- **Password Error Isolation**: Rooms with different passwords cannot decrypt each other's messages
- **Server Blind Spot**: The server can never know the room password

### Three-Layer Security System

#### Layer 1: RSA-2048 Server Identity Authentication
- Server generates temporary RSA-2048 key pairs on startup, automatically rotated every 24 hours
- Client verifies server public key on connection to prevent man-in-the-middle attacks
- Private keys exist only in server memory and are never persistently stored

#### Layer 2: ECDH-P384 Key Agreement
- Each client generates independent elliptic curve key pairs (P-384 curve)
- Establishes shared keys through Elliptic Curve Diffie-Hellman key exchange protocol
- Each client has an independent encrypted channel with the server

#### Layer 3: Hybrid Authenticated Symmetric Encryption (AEAD)
- **Server Communication**: Uses **AES-256-GCM** to authenticate and encrypt control messages between client and server
- **Client Communication**: Uses **XChaCha20-Poly1305** (24-byte random nonce + directional room/peer AAD + monotonic replay sequence numbers) to encrypt chat content between clients
- Each message uses an independent random IV/nonce; any bit-flip or cross-context replay is rejected on authentication

## 🔄 Complete Encryption Process

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server
    participant O as Other Clients

    Note over C,S: Phase 1: Server Identity Authentication (RSA-2048)
    C->>S: WebSocket Connection
    S->>C: RSA-2048 Public Key
    
    Note over C,S: Phase 2: Client-Server Key Exchange (P-384 ECDH)
    C->>S: P-384 ECDH Public Key
    S->>C: P-384 Public Key + RSA Signature
    Note over C: Verify RSA signature and derive AES-256 key
    Note over S: Derive AES-256 key from P-384 ECDH
    
    Note over C,S: Phase 3: Room Authentication
    C->>S: Join Request (Room Hash, AES-256 encrypted)
    Note over S: Add client to room/channel
    S->>C: Member List (Other client IDs, encrypted)
    
    Note over C,O: Phase 4: Inter-Client Key Exchange (Curve25519)
    Note over C: Generate Curve25519 key pair for each member
    C->>S: Curve25519 Public Key Bundle (AES-256 encrypted)
    S->>O: Forward Client C's public key
    O->>S: Return other clients' Curve25519 public keys
    S->>C: Forward other clients' public keys
    
    Note over C,O: Phase 5: Password-Enhanced Key Derivation
    Note over C: Client Key = ECDH_Curve25519(own private key, other's public key) XOR SHA256(password)
    Note over O: Client Key = ECDH_Curve25519(own private key, other's public key) XOR SHA256(password)
    
    Note over C,O: Phase 6: Identity Authentication
    C->>S: Username (ChaCha20 encrypted with client key)
    S->>O: Forward encrypted username
    O->>S: Username (ChaCha20 encrypted with client key)
    S->>C: Forward encrypted username
    Note over C,O: Both clients now verify each other's identity
    
    Note over C,O: Phase 7: Secure Message Transmission (Double-layer encryption)
    Note over C: 1. ChaCha20 encrypt(message content)<br/>2. AES-256 encrypt(transport layer wrapper)
    C->>S: Double-layer encrypted message
    Note over S: Decrypt AES-256 transport layer<br/>Extract ChaCha20 encrypted data<br/>Cannot decrypt message content
    S->>O: Forward ChaCha20 encrypted data
    Note over O: Decrypt AES-256 transport layer<br/>ChaCha20 decrypt to get message content
```

## 🛠️ Technical Implementation

- **Web Cryptography API**: Native browser cryptography (RSA-2048, ECDH P-384, ECDSA P-256, PBKDF2-HMAC-SHA256) with hardware acceleration
- **@noble/ciphers**: Audited pure-JavaScript AEAD library implementing XChaCha20-Poly1305 and AES-256-GCM
- **@rabbit-company/ml-kem**: RustCrypto FIPS 203 WebAssembly ML-KEM-768 implementation (lazily loaded on demand)
- **elliptic.js**: Elliptic curve cryptography library implementing Curve25519
- **js-sha256**: SHA-256 and HMAC-SHA256 (HKDF) implementation

## 🔬 Security Verification

### Encryption Process Verification
Users can observe the complete encryption and decryption process through browser developer tools to verify that messages are indeed encrypted during transmission.

### Network Traffic Analysis
Network packet capture tools can verify that all WebSocket transmitted data is unreadable encrypted content.

### Code Security Audit
All encryption-related code is completely open source, using standard cryptographic algorithms. Security researchers are welcome to conduct independent audits.

## ⚠️ Security Recommendations

- **Use Strong Room Passwords**: Room passwords directly affect end-to-end encryption strength; complex passwords are recommended
- **Password Confidentiality**: If a room password is leaked, all communication content in that room may be decrypted
- **Use Latest Modern Browsers**: Ensure security and performance of cryptographic APIs

## 🤝 Security Contributions

Security researchers are welcome to report vulnerabilities and conduct security audits. Critical security issues will be fixed within 24 hours.

## 📄 License & Attribution

### Open Source License
This project is licensed under the **ISC License** (see [`LICENSE`](LICENSE)).

### Fork lineage & original author
AegisChat is a fork (derivative work) of **[shuaiplus/NodeCrypt](https://github.com/shuaiplus/nodecrypt)**.
- The original work © 2024 NodeCrypt (shuaiplus) is ISC-licensed; its original copyright notice is fully retained in `LICENSE` as the license requires.
- Starting in 2026, **VJJJ.DE** renamed and modified this project; those modifications are also released under the ISC License above.
- Per the ISC License, any redistributed copy must retain both the original copyright notice and this permission notice.

### Key modifications by VJJJ.DE (relative to upstream NodeCrypt)
> A complete, auditable source snapshot (per-file SHA-256 + `source.zip` hash) is published at the deployed `/source/` page.

- **Rename & branding**: NodeCrypt → **AegisChat**; new landing hero, manual light/dark toggle, dark-mode fixes.
- **Post-quantum (PQC, FIPS 203)**: optional per-peer **X25519 + ML-KEM-768** hybrid session keys (browser wasm, runtime self-test, never falsely claims readiness); suite negotiation, upgrade-only gate, re-negotiation.
- **Message authentication (H2)**: client messages upgraded from unauthenticated ChaCha20 to **XChaCha20-Poly1305 (AEAD + directional AAD + replay protection)**, relay channel upgraded from AES-CBC to **AES-256-GCM**; post-quantum key derivation via **HKDF** (domain separation + key confirmation).
- **Identity authentication (H1)**: long-term identity key (ECDSA P-256) **signs the handshake; peers verify** and reject tampered keys; pairwise out-of-band safety number.
- **PQC-only mode**: room-level toggle so non-upgraded members only see a placeholder, eliminating the classical-copy leak.
- **🔥 Ephemeral messaging**: 1–10s view-triggered burn-after-reading (hold/right-click Send), one-click `recall_all` for sent messages/files, and automatic purge-on-leave.
- **Quick start**: public room / encrypted room (random strong credentials + auto-copied share link) / **appointment room (QR of the join link, save/print)**.
- **Static source-audit page**: auditable source browser at `/source/` with deterministic `source.zip`, `SHA256SUMS`, and a deployed-asset hash attestation chain.
- Various upstream fixes (dark mode, language default, connection/negotiation timing).

> Note: the original NodeCrypt design, three-layer crypto approach, and core implementation belong to the upstream author shuaiplus; the above are VJJJ.DE's incremental changes.

## ⚠️ Legal & Compliance Notice

1. **Purpose & Technical Neutrality**: This project and deployed service (`vjjj.de`) provide an open-source (ISC-licensed) end-to-end encrypted (E2EE) communication tool for legitimate privacy protection, security research, and technical exchange.
2. **Compliance with Local Laws**: You are solely responsible for ensuring that your use of this service complies with all applicable laws and regulations in your jurisdiction (and your peers' jurisdictions). If the use of encrypted communication tools is restricted or prohibited in your region, please do not use this service.
3. **Zero-Knowledge Architecture & Liability**: All encryption and decryption occur locally on client devices with no message database. The relay server only forwards ciphertext, holds no decryption keys, and cannot view, moderate, or recover any content. Users bear sole legal responsibility for all content they transmit; the operator and contributors assume no liability for user conduct.
4. **Service "As Is"**: This service is provided "AS IS" without warranty of any kind. The operator reserves the right to restrict access or discontinue the service at any time without prior notice.
5. **Contact**: For compliance inquiries or infrastructure-level reports, please contact: `abuse@vjjj.de`.

---

**AegisChat** - True End-to-End Encrypted Communication 🔐

*"In the digital age, encryption is the last line of defense for privacy"*
