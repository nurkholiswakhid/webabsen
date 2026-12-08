# System Architecture Specification (`SYSTEM_ARCHITECTURE.md`)

**Authoritative Owner:** System Structure, Module Boundaries, Data Flows, and Execution Architecture  
**Cross-References:** [`TECH_STACK.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/TECH_STACK.md), [`DATABASE_SCHEMA.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/DATABASE_SCHEMA.md), [`API_SPECIFICATION.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/API_SPECIFICATION.md), [`SECURITY.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/SECURITY.md)

---

## 1. Architectural Style and Rationale

The application implements a **Single-Company Modular Monolith** deployed per installation (`KONFIG-01`, `KONFIG-02`) backed by a single PostgreSQL 17 database, an encrypted local/object photo store, and an out-of-database checkpoint storage sink.

### Key Architectural Principles
1. **Strict Server Authority (`VALID-06`, `C10`):** All business invariants, authorization checks, server timestamps, geospatial validation, and session derivations execute exclusively in backend domain services. The React SPA is an untrusted presentation client.
2. **Acyclic Modular Boundaries:** Every domain capability belongs to one owning backend module under `src/modules/`. Cross-module calls follow strict downward dependency rules; UI presentation never embeds domain policies.
3. **Fail-Closed Auditing & Atomicity (`AUDIT-07`, `INTEGRITAS-10`):** Domain mutations invoke `audit` and `integrity` within a single ACID transaction. If audit persistence fails, the entire business operation rolls back.
4. **Lock-Minimized Hash-Chain Concurrency (`DB-002`):** Expensive cryptographic, image processing, and I/O steps execute *before* acquiring short-lived PostgreSQL `chain_heads` locks.

---

## 2. System Context and Runtime Topology

```mermaid
flowchart LR
    EMP["Employee Mobile/Desktop Browser"] -->|HTTPS REST + Live Selfie + GPS| PROXY["Reverse Proxy (Caddy / Nginx TLS)"]
    STAFF["Supervisor / HR Admin / Auditor Browser"] -->|HTTPS REST + Password/TOTP| PROXY
    PROXY --> API["Fastify API Server (Node.js 22)"]
    API --> PG[("PostgreSQL 17 Primary DB")]
    API --> PHOTOS["Encrypted Photo Store (AES-256-GCM)"]
    WORKER["Background Worker (Node.js 22)"] --> PG
    WORKER --> PHOTOS
    WORKER -->|00:05 Checkpoint Write| CKPT["External Checkpoint Storage"]
    WORKER -->|SMTP TLS Alerts & Checkpoints| SMTP["Company SMTP Relay"]
    API -.->|KONFIG-10 Startup/Manual| TESTDB[("Isolated compliance_test Schema")]
    WORKER -.->|KONFIG-10 Daily Run| TESTDB
```

---

## 3. Application Modules and Dependency Direction

### 3.1 Module Ownership Matrix

| Module (`src/modules/*`) | Owned Responsibilities | Allowed Outbound Dependencies |
|---|---|---|
| `shared` | Domain enums, `Appendix B` error classes, Class B Safe Bounds, `Locked Rules Level`, Haversine math, canonical SHA-256 JSON hashing, IANA timezone helpers | None (pure leaf module) |
| `infra` | PostgreSQL `pg`/Drizzle pool, `chain_heads` TX helper, AEAD photo storage driver, checkpoint file/S3 sink, `nodemailer`, redacted `pino` logger | `shared` |
| `audit` | Fail-closed append-only `audit_logs` writer (`AUDIT-01..08`), role-scoped audit query & CSV export | `shared`, `infra` |
| `config` | Class A/B versioned DB config loader (`KONFIG-01..08`), Safe Bounds enforcement, `.env` startup guard (`KONFIG-05`), `KONFIG-10` Compliance Self-Check & Safe Mode state | `shared`, `infra`, `audit` |
| `auth` | Employee PIN (`Argon2id` + pepper), non-employee Password + TOTP (`AUTH-12`), recovery codes, rate limiter (`AUTH-04/05`), `HttpOnly` device binding & `AUTH-10/11`, sessions (`AUTH-14`), Auditor email reset (`AUTH-13`) | `shared`, `infra`, `audit`, `config` |
| `master` | Employees, Sites, Shifts, Site Supervisors, Assignments (`MASTER-01..09`), face-to-face confirmation (`MASTER-05`), weekly master change report (`MASTER-06`), `Periode Rekap` locking (`MASTER-10`), dual-HR governance approvals | `shared`, `infra`, `audit`, `config`, `notifications` |
| `attendance` | Two-stage attendance (`ABSEN-07`), derived `Sesi Kerja` checks (`VALID-01..10`), GPS verification (`LOKASI-01..08`), `sharp` photo validation & AEAD storage (`FOTO-01..06`), privacy notice consent (`FOTO-08`) | `shared`, `infra`, `audit`, `config`, `auth`, `master`, `integrity` |
| `history` | Role-scoped session history, dynamic summaries (`RIWAYAT-01..09`), monthly recaps & post-lock Adjustments (`RIWAYAT-12..13`), sanitized CSV export (`RIWAYAT-11`), rejected attempts query (`RIWAYAT-14`) | `shared`, `infra`, `audit`, `config`, `master` |
| `corrections` | Correction & `Absensi Susulan` filing (`KOREKSI-01..14`), routing & 3-day escalation (`KOREKSI-07`, `11`), retroactive `VALID-*` checks, `CORRECTION`/`MAKEUP` event creation | `shared`, `infra`, `audit`, `config`, `master`, `attendance`, `integrity`, `notifications` |
| `anomalies` | All 10 anomaly rules (`ANOMALI-01..10`), weekly 5% photo sample batching & review (`FOTO-07`), review queue & 7-day unreviewed highlighting | `shared`, `infra`, `audit`, `config`, `master`, `notifications` |
| `integrity` | Gapless `attendance_events` & `audit_logs` chain appending, `00:05` checkpoint dispatch (`INTEGRITAS-07`), Integrity Verification (`INTEGRITAS-04`), restore incident acknowledgment (`INTEGRITAS-09`), annual segment pruning (`INTEGRITAS-11`) | `shared`, `infra`, `audit`, `config`, `notifications` |
| `notifications` | In-app notification store (`NOTIF-01`) & persistent SMTP outbox (`NOTIF-02`, zero credentials `NOTIF-04`) | `shared`, `infra`, `config` |
| `bootstrap` | One-time Installer (`KONFIG-11`), startup anti-downgrade gate (`KONFIG-12`), dual-HR-approved ≤7d developer access window (`KONFIG-14`) | `shared`, `infra`, `audit`, `config`, `auth`, `master`, `notifications` |

```mermaid
flowchart TD
    HTTP["Fastify Route Handlers + RBAC Guards"] --> AUTH["auth"]
    HTTP --> MASTER["master"]
    HTTP --> ATT["attendance"]
    HTTP --> HIST["history"]
    HTTP --> CORR["corrections"]
    HTTP --> ANOM["anomalies"]
    HTTP --> INTEG["integrity"]
    HTTP --> CFG["config"]
    HTTP --> BOOT["bootstrap"]

    ATT --> AUTH
    ATT --> MASTER
    ATT --> INTEG
    CORR --> ATT
    CORR --> MASTER
    CORR --> INTEG
    CORR --> NOTIF["notifications"]
    ANOM --> MASTER
    ANOM --> NOTIF
    INTEG --> NOTIF
    MASTER --> NOTIF
    AUTH --> CFG
    CFG --> AUDIT["audit"]
    ATT --> AUDIT
    CORR --> AUDIT
    INTEG --> AUDIT
    AUDIT --> INFRA["infra"]
    INFRA --> SHARED["shared"]
```

*Dependency Invariant:* Circular imports between domain modules are forbidden and enforced via lint dependency rules (`AGENTS.md`). Note that `audit` emits `audit_logs` directly through `infra` using the shared `chain_heads` helper to avoid any circular dependency with `integrity` (while `integrity` reads `audit_logs` & `attendance_events` to verify chains and emit checkpoints).

---

## 4. Core Execution Flows

### 4.1 Startup, Anti-Downgrade, Config Validation, and Compliance Gate

```mermaid
sequenceDiagram
    participant Boot as Startup Runner
    participant Env as ".env Loader (KONFIG-05)"
    participant DB as PostgreSQL
    participant TestDB as "compliance_test Schema"
    participant Safe as Safe Mode Flag

    Boot->>Env: Parse & validate strictly allowed infra keys
    alt Unknown or Business Key in .env
        Env-->>Boot: Abort startup immediately (exit non-zero)
    end
    Boot->>DB: Run pending migrations + verify locked_rules_level >= DB level (KONFIG-12)
    Boot->>DB: Load & Zod-validate active settings_version against Class B bounds (KONFIG-06)
    alt Invalid settings_version
        Boot->>DB: Fallback to last valid settings_version + queue HR/Auditor alert
    end
    Boot->>TestDB: Reset compliance_test & run C1-C21 Vitest suite (KONFIG-10)
    Boot->>DB: Inspect prod pg_catalog privileges/triggers on append-only tables
    alt Any Compliance Check Fails
        Boot->>Safe: Set safe_mode_active = true + enqueue HR/Auditor email & in-app alert
    else All Checks Pass
        Boot->>Safe: Ensure safe_mode_active = false & start HTTP listener
    end
```

### 4.2 Authentication and Registered Device Binding (`AUTH-01`–`AUTH-14`)

1. Employee submits `employee_code` + `pin`. Rate limiter checks `__Host-webabsen-did` (`10/15m`) and client IP (`30/15m`) in `auth_rate_limits` (`AUTH-05`).
2. Server checks `employees` lock state (`AKUN-TERKUNCI`), verifies PIN via `Argon2id` + external `AUTH_HASH_PEPPER`. Invalid ID, wrong PIN, or inactive status all return identical `IDENTITAS-GAGAL` (`AUTH-03`).
3. Valid PIN checks `registered_devices` against `__Host-webabsen-device` cookie:
   - If cookie maps to **another** employee → reject `PERANGKAT-TERIKAT-LAIN`, log both employee IDs (`AUTH-09`), trigger `ANOMALI-01` check.
   - If cookie missing/revoked (and NOT first-time `AUTH-08` activation) → reject `PERANGKAT-BELUM-TERDAFTAR`, create/deduplicate `device_registration_requests` (`AUTH-10`), notify Supervisor.
   - If first-time `AUTH-08` activation → auto-register device #1 and force PIN change (`PIN_CHANGE_ONLY` scope).
4. Valid device + valid PIN issues `HttpOnly; Secure; SameSite=Strict` session cookie (`EMPLOYEE_ATTENDANCE` / `EMPLOYEE_PORTAL` or `PIN_CHANGE_ONLY`).

### 4.3 Two-Stage Attendance, GPS Validation, and Photo Persistence (`ABSEN-07`, `LOKASI-*`, `FOTO-*`)

```mermaid
sequenceDiagram
    participant UI as Browser Client
    participant API as Fastify Attendance Handler
    participant Auth as Auth & Device Guard
    participant Crypto as "sharp + SHA-256 + AES-GCM"
    participant Store as Encrypted Photo Store
    participant DB as "PostgreSQL (TX + Locks)"

    Note over UI,API: Stage 1 (Pre-Validation & Token Issuance)
    UI->>API: POST /attendance/stage1 {intended_type, lat, lng, accuracy_m}
    API->>Auth: Verify session, device cookie, privacy consent (FOTO-08), Safe Mode (KONFIG-10)
    API->>DB: Lock employee FOR UPDATE; check VALID-01..04; resolve Effective Site
    API->>API: Validate GPS accuracy <= threshold & Haversine distance <= radius
    alt Stage 1 Fails
        API->>DB: Append audit_logs (REJECTED + reason_code + coords) & evaluate ANOMALI-10
        API-->>UI: 4xx Rejection + Indonesian guidance (no photo taken)
    else Stage 1 Passes
        API->>DB: Invalidate old unused tokens; insert attendance_tokens (TTL 1-3m)
        API-->>UI: 200 OK {attendance_token, expires_at, site_snapshot}
    end

    Note over UI,API: Stage 2 (Live Camera Capture + Fresh GPS + Atomic Commit)
    UI->>UI: Capture live frame via getUserMedia + canvas; poll fresh GPS (maximumAge=0)
    UI->>API: POST /attendance/stage2 (multipart: token, lat, lng, accuracy_m, selfie.jpg)
    API->>Crypto: Validate JPEG/PNG/WebP magic bytes & dims, re-encode via sharp, compute photo_hash, AES-256-GCM encrypt in memory
    API->>Store: Write encrypted temp blob (deleted immediately if DB TX fails!)
    API->>DB: BEGIN TX -> Lock employee FOR UPDATE -> Consume Token Absen -> Re-verify ALL VALID & LOKASI rules
    alt Stage 2 Validation Fails
        DB->>DB: ROLLBACK attendance changes -> Append audit_logs (REJECTED) in clean TX
        API->>Store: Purge unreferenced temp photo immediately (FOTO-04)
        API-->>UI: 4xx Rejection (Appendix B code)
    else Stage 2 Validation Passes
        DB->>DB: Lock chain_heads (ATTENDANCE_EVENTS then AUDIT_LOGS) -> Insert attendance_events + attendance_photos + audit_logs -> Revoke employee session (AUTH-14) -> COMMIT
        API->>API: Trigger non-blocking anomaly checks (ANOMALI-02,03,06,07)
        API-->>UI: 201 Created {event_id, timestamp, site_name, type}
    end
```

### 4.4 Correction & Absensi Susulan Approval Flow (`KOREKSI-01`–`14`)

1. Submission validates deadlines (`KOREKSI-08`), reason length (`≥20 chars`), `KOREKSI-04` session constraints (or `Berhak Susulan = Ya` unlinked audit entry `KOREKSI-09`), and single pending-request invariant (`GAP-14`).
2. Routing service computes `assigned_approver_role` from the event's `site_id` (`KOREKSI-07`). Daily worker marks requests pending `>3 days` (`KOREKSI-11`) with `escalated_to_hr_at` so HR Admin also sees them.
3. Approval acquires `SELECT ... FOR UPDATE` on `attendance_requests` (`first-decision-wins`), enforces `approver != submitter AND approver != subject`, checks `Safe Mode = false`, runs `KOREKSI-09(e)` retroactive `VALID-*` checks (for `Susulan`), determines if `Tanggal Sesi` period is `LOCKED` (`KOREKSI-13`), and atomically writes the `CORRECTION`/`MAKEUP` `attendance_events` row + `audit_logs` entry + notification.

### 4.5 Audit, Integrity Verification, and Daily Checkpoints (`INTEGRITAS-01`–`11`)

1. Every business TX writes `audit_logs` atomically (`AUDIT-07`, `INTEGRITAS-10`).
2. Daily at `00:05` (installation reporting timezone), worker reads `chain_heads` tails for both chains, writes a JSON manifest + HMAC/SHA-256 digest to **external checkpoint storage**, logs `integrity_checkpoints`, and enqueues emails to all active Auditors (`NOTIF-02`). Failures trigger exponential retry + alerts.
3. Weekly and on-demand Auditor Verification streams `chain_segment_anchors` + `attendance_events` + `audit_logs` sequentially, recomputes every row's canonical SHA-256 hash and `prev_hash`, checks gapless `seq`, compares tail hashes against stored external checkpoints (`GAP-24`), logs result (`Utuh` / `Tidak Utuh` / `Tidak Dapat Diverifikasi`), and notifies on failure.

---

## 5. Error Handling and Security Boundaries

- **Error Boundary:** Fastify global error handler maps Zod errors (`400`), auth/session errors (`401`/`403`), `Appendix B` attendance domain rejections (`400`/`403`/`409`/`422`/`429`/`503`), and unexpected faults (`500` `SISTEM-GALAT`) uniformly using [`ERROR_HANDLING.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/ERROR_HANDLING.md), never leaking stack traces or secrets.
- **Security Boundaries:**
  - *Untrusted Boundary:* Browser client (GPS, camera stream, DOM) — validated server-side; residual physical spoofing limits documented in [`SECURITY.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/SECURITY.md).
  - *Application Boundary:* Fastify API + RBAC & site-scope guards (`site_supervisors`, `user_roles`).
  - *Persistence Boundary:* PostgreSQL `app_user` (`SELECT/INSERT` on append-only tables, enforced by `REVOKE` + triggers) vs external encrypted photo volume + external checkpoint storage.
