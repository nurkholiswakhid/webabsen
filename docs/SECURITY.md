# Security Architecture and Threat Model (`SECURITY.md`)

**Authoritative Owner:** Threat Model, Cryptographic Controls, Access Enforcement, Hardening, and Honest Limitations  
**Cross-References:** [`PRD.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/PRD.md) (§13 `M1–M18`, §15), [`ADR-002`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/adr/ADR-002-cryptographic-hash-chain-and-checkpoints.md), [`ADR-003`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/adr/ADR-003-pin-auth-and-device-binding.md)

---

## 1. Security Objectives and Threat Model

The system protects payroll-input attendance integrity against **internal and external adversaries** across three trust tiers:
1. **Unauthenticated / External Attackers:** ID/PIN enumeration, brute-force guessing, forged HTTP attendance replays, XSS/CSRF token theft, spreadsheet CSV formula injection.
2. **Malicious Authenticated Employees / Colluding Supervisors:** Buddy punching (`titip absen`), device-clock manipulation, off-site GPS spoofing, gallery/recycled selfie uploads, multi-tab race conditions, self-approval of corrections.
3. **Privileged Insiders (HR Admin / Sysadmin / DBA):** Retroactive attendance editing, audit log deletion, phantom employee creation, silencing security controls via settings/files, or modifying DB hash chains directly.

---

## 2. Cryptographic Controls and Key Management

| Secret / Asset | Algorithm & Parameters | Key / Secret Storage | Notes |
|---|---|---|---|
| **Employee PINs & Staff Passwords** (`SEC-001`) | `Argon2id` (`m=64 MiB, t=3, p=1`) + keyed `AUTH_HASH_PEPPER` (≥32 random bytes) | Pepper stored exclusively in host environment secret (`ENVIRONMENT_CONFIGURATION.md`), never in PostgreSQL | Defeats DB-dump-only offline cracking of low-entropy 6–10 digit PINs (`GAP-06`). |
| **Device Tokens, Session IDs, Setup & Reset Tokens** | `256-bit` CSPRNG (`crypto.randomBytes(32)`) stored as `SHA-256` hex digest in DB | Client receives opaque secret exclusively in `HttpOnly; Secure; SameSite=Strict` cookies (except 1-time reset links) | Constant-time checks; unusable from `document.cookie` or XSS. |
| **Photo Files at Rest** (`SEC-002`) | `AES-256-GCM` per-photo random `256-bit DEK` + `96-bit IV`, DEK wrapped via `PHOTO_KEK` | `PHOTO_KEK` stored exclusively in host secret store outside DB & photo disk | Hashing (`photo_hash = SHA-256(normalized_jpeg)`) occurs pre-encryption so `INTEGRITAS-08` and `ANOMALI-07` hold across key rotations. |
| **TOTP Secrets at Rest** | `AES-256-GCM` encrypted with `TOTP_KEK` | `TOTP_KEK` in host secret store | Replay window enforces single-use per 30 s step (`AUTH-12`). |
| **Hash Chains (`attendance_events`, `audit_logs`)** | `SHA-256` over deterministic canonical JSON + `seq` + `prev_hash` | Serialized via `chain_heads` locks; daily tail hashes written to external WORM/checkpoint sink + Auditor emails (`INTEGRITAS-07`) | External checkpoints optionally signed with `CHECKPOINT_HMAC_KEY` for independent origin integrity. |

---

## 3. Web Application & API Security Controls

- **Authorization Enforcement:** Every endpoint applies declarative Fastify pre-handler guards enforcing: (1) valid session & role membership (`user_roles`), (2) `PIN_CHANGE_ONLY` restriction (`SYS-001`), (3) site assignment ownership (`site_supervisors` for Supervisors), (4) ownership/subject exclusions (`approver != submitter && != subject`, `reviewer != subject`), and (5) `Safe Mode` mutation gate (`KONFIG-10`).
- **Content Security Policy (CSP):** Strict `@fastify/helmet` policy (`default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `img-src 'self' blob: data:` for canvas selfie preview & local QR code). No third-party CDNs or analytics scripts (`KONFIG-13`).
- **Upload & CSV Hardening:** Stage 2 multipart limited to `2 MB`, strictly decoded and re-encoded via `sharp` (`stripMetadata()`, `≥320×240`) to neutralize EXIF XSS, polyglots, or decompression bombs (`GAP-18`). CSV exports prefix `'`, escaping `=`, `+`, `-`, `@`, `\t`, `\r` (`RIWAYAT-11`).
- **Rate Limiting & Anti-Enumeration (`AUTH-03`, `04`, `05`):** Generic error messages (`"ID atau PIN tidak sesuai."`) with Argon2id always evaluated (dummy hash verify when ID unknown to flatten timing side-channels), paired with per-device (`10/15m`) and per-IP (`30/15m`) throttling.

---

## 4. Database, Privacy (UU PDP), and Infrastructure Boundaries

- **Append-Only DB Hardening (`DB-003`):** `app_user` lacks `UPDATE` and `DELETE` privileges on `attendance_events`, `audit_logs`, and `chain_segment_anchors`; `BEFORE UPDATE OR DELETE` triggers block modifications even under misconfigured permissions.
- **UU No. 27 Tahun 2022 (UU PDP) Controls (`§12.2`):**
  - Explicit versioned consent (`FOTO-08`) required prior to recording biometrics/photos/location.
  - Strict photo view authorization (`FOTO-05`) with mandatory audit logging for every non-owner view.
  - Automated retention purge (`FOTO-06`, `INTEGRITAS-11`) preserving `photo_hash` and `chain_segment_anchors` only; **final legal retention windows (`12m`/`5y` defaults) remain gated on legal counsel review (`OPEN-02`)**.
- **Developer Access & Zero Telemetry (`KONFIG-13`, `14`):** Zero built-in support accounts and zero outbound telemetry calls. Time-boxed `≤7d` read-only diagnostic endpoint activates solely upon dual-HR-Admin approval (`developer_access_windows`), notifying all Auditors and logging every diagnostic access.

---

## 5. Honest Residual Risks and Non-Claims (`PRD §15` & Master Prompt §3.5/§3.6/§3.10)

This specification explicitly **does not claim** guarantees impossible within browser and self-hosted threat models:
1. **Browser Geolocation Authenticity:** Web browsers cannot verify hardware GNSS provenance or read OS mock-location flags (`isFromMockProvider`). `LOKASI-03` verifies only browser-reported coordinates and accuracy. Rooted/mocked devices or browser DevTools overrides can spoof coordinates; mitigations are `ANOMALI-06` and `ANOMALI-10` only.
2. **Physical Camera Provenance:** `getUserMedia` prevents `<input type="file">` gallery UX (`FOTO-02`), **not** virtual webcam drivers (e.g., OBS VirtualCam) or custom HTTP replay tools. `ANOMALI-07` detects exact-byte photo reuse only; human inspection via `FOTO-07` mitigates substitution.
3. **Database/Host Root Compromise:** Hash chains and `BEFORE UPDATE` triggers **cannot prevent** an attacker with OS root or PostgreSQL superuser (`postgres`) access from rewriting data or altering application binaries. They ensure **post-hoc detection** whenever an untampered external daily checkpoint (`INTEGRITAS-07`) or Auditor email copy exists.
4. **OS-Level Developer Access (`KONFIG-14`):** Application-layer approval windows cannot restrict OS/SSH/DB access granted outside the application by the company's infrastructure administrators; host PAM/bastion controls remain an organizational responsibility.
