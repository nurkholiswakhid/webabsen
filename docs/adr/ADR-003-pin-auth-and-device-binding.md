# ADR-003: Low-Entropy PIN Hardening and Browser Device Token Binding

- **Status:** Proposed (Pending Engineering Sign-Off; `GAP-10` recovery awaits stakeholder sign-off)
- **Date:** 2026-12-08
- **Related Requirements:** `AUTH-01`–`14`, `§12.1`, `GAP-06`, `GAP-08`, `GAP-10`

## Context
Employees authenticate with numeric PINs (default 6 digits, Class B `6–10`), which inherently contain low entropy (`< 20 bits` for 6 digits). Furthermore, `AUTH-09` requires binding each browser to a single registered employee token without native mobile device identifiers (`§4.2`).

## Decision
1. **Keyed Argon2id Hashing (`SEC-001`):** Hash PINs and passwords using `@node-rs/argon2` (`Argon2id`, `memoryCost: 65536 KiB`, `timeCost: 3`, `parallelism: 1`) **plus an external cryptographic secret (`AUTH_HASH_PEPPER`)** stored exclusively in environment secrets outside PostgreSQL. A leaked DB dump alone cannot be brute-forced offline without the host pepper.
2. **HttpOnly Server-Issued Device Cookie (`SEC-003`):** Store the registered device token (`32` random CSPRNG bytes) inside an **`HttpOnly; Secure; SameSite=Strict`** cookie (`__Host-webabsen-device`), persisting only its `SHA-256` hash in `registered_devices`. Unlike `localStorage`, `HttpOnly` cookies cannot be exfiltrated via XSS and survive Safari iOS ITP 7-day script-storage eviction.
3. **Pre-Registration Rate Limiting (`AUTH-05`):** Track failed PIN attempts by both registered/provisional device cookie (`__Host-webabsen-did`, `10/15min`) and source IP (`30/15min`) inside `auth_rate_limits`, combined with account lockouts (`AUTH-04`).
4. **TOTP & Recovery Codes (`AUTH-12`, `GAP-10`):** Use RFC 6238 TOTP secrets encrypted at rest with `TOTP_KEK` (`AES-256-GCM`) and generate 8 single-use Argon2id-hashed backup recovery codes upon enrollment.

## Consequences
- **Positive:** Blocks XSS theft of device tokens, neutralizes DB-only offline PIN cracking, and meets browser compatibility targets (`NFR-005`).
- **Residual Risks:** Clearing browser cookies on a registered phone invalidates the device token, requiring Supervisor re-approval (`AUTH-10`); unauthenticated users clearing cookies also reset the per-device rate-limit bucket, leaving IP throttling (`30/15min`) as the fallback control; host compromise exposing both `AUTH_HASH_PEPPER` and DB enables offline PIN guessing.
