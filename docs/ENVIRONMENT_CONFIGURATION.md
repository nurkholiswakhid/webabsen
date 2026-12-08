# Environment Configuration Specification (`ENVIRONMENT_CONFIGURATION.md`)

**Authoritative Owner:** Infrastructure Variables, Secrets Handling, and Startup Config Validation (`KONFIG-05`)  
**Cross-References:** [`PRD.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/PRD.md) (`KONFIG-05`, `06`, `13`), [`SECURITY.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/SECURITY.md)

---

## 1. Strict Separation Rule (`KONFIG-05`)

Configuration files / environment variables may **ONLY** hold infrastructure, cryptographic key, and connectivity parameters.
- **Forbidden Keys:** Placing ANY Class A, Class B, or Class C business parameter (e.g., `RADIUS`, `PIN_LENGTH`, `RETENTION`, `LOCKOUT`, `ALLOW_OFFLINE`) or **any unrecognized application key** inside `.env` causes immediate startup failure (non-zero exit code).
- Validation executes via strict Zod `.strict()` schema parsing against an isolated `APP_` / known-key allowlist before listening for HTTP traffic.

---

## 2. Allowed Infrastructure Variables

| Variable | Required | Secret | Description & Constraints |
|---|---|---|---|
| `NODE_ENV` | Yes | No | `production` \| `development` \| `test` |
| `APP_PORT` | Yes | No | Internal Fastify HTTP port (default `3000`) |
| `APP_PUBLIC_ORIGIN` | Yes | No | Canonical HTTPS origin (e.g., `https://absen.perusahaan.co.id`) for CSRF & reset links |
| `DATABASE_URL` | Yes | Yes | PostgreSQL 17 connection string using **`app_user`** runtime credentials |
| `MIGRATOR_DATABASE_URL` | Upgrade/CLI | Yes | Privileged **`migrator_role`** DSN (never passed to runtime `app` container) |
| `COMPLIANCE_TEST_DATABASE_URL` | Yes | Yes | DSN targeting isolated `compliance_test` schema/DB (`KONFIG-10`) |
| `AUTH_HASH_PEPPER` | Yes | Yes | ≥64 hex chars (`32+` random bytes) external Argon2id pepper (`SEC-001`) |
| `PHOTO_KEK` | Yes | Yes | 64 hex chars (`256-bit` AES-GCM Key Encryption Key for selfies `SEC-002`) |
| `TOTP_KEK` | Yes | Yes | 64 hex chars (`256-bit` AES-GCM key for TOTP secrets) |
| `CHECKPOINT_HMAC_KEY` | Yes | Yes | ≥64 hex chars for signing external daily checkpoint manifests |
| `PHOTO_STORAGE_DRIVER` | Yes | No | `local` \| `s3` |
| `PHOTO_LOCAL_DIR` | If `local` | No | Dedicated path outside PostgreSQL data dir (e.g., `/var/lib/webabsen/photos`) |
| `CHECKPOINT_STORAGE_DRIVER` | Yes | No | `local` \| `s3` (must reside off primary DB volume `INTEGRITAS-07`) |
| `CHECKPOINT_LOCAL_DIR` | If `local` | No | Dedicated external checkpoint mount (e.g., `/mnt/checkpoints`) |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | If `s3` | Yes | S3-compatible Object-Lock endpoint (optional infra choice) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Yes | Yes | TLS SMTP relay for daily checkpoints, security alerts & Auditor resets (`NOTIF-02`) |
| `LOG_LEVEL` | No | No | `info` (default) \| `warn` \| `error` \| `debug` (`pino` redaction always active) |
| `TRUST_PROXY_HOPS` | No | No | Integer hop count behind Caddy/Nginx (`1` default) for accurate `req.ip` (`AUTH-05`) |

---

## 3. Secrets Lifecycle Rules

- Never commit `.env` files with production secrets to version control.
- Rotate `PHOTO_KEK` or `TOTP_KEK` via offline re-wrapping utility without changing `attendance_events.photo_hash`.
- Rotate `AUTH_HASH_PEPPER` only with versioned key IDs or planned PIN re-hash window.
- Seed sample data (`PRD §8`) is gated behind `NODE_ENV=development` and strictly absent in `production` builds (`KONFIG-11`).
