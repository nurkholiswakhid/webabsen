# Technology Stack Specification (`TECH_STACK.md`)

**Authoritative Owner:** Technology Selection, Version Pinning, and Dependency Governance  
**Cross-References:** [`SRS.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/SRS.md), [`ADR-001`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/adr/ADR-001-technology-selection.md)

---

## 1. Selection Criteria and Architectural Alignment

Technology selections are optimized for the system's real constraints:
1. **Single-Company Self-Hosted Deployment (`KONFIG-01`, `KONFIG-02`):** Must deploy reliably on standard Linux VPS/VM/Docker environments with zero cloud-vendor lock-in and zero outbound telemetry (`KONFIG-13`).
2. **Moderate Transactional Scale (`NFR-001`):** Sustained `200 attendance submissions/minute` (~3.33 req/s; burst ~25 req/s) fits comfortably inside a single modular-monolith API + PostgreSQL instance, avoiding distributed microservice failure modes.
3. **Hard Transactional & Immutability Guarantees (`INTEGRITAS-01`, `03`, `10`, `VALID-06`):** Requires mature ACID transactions, `SELECT ... FOR UPDATE` row locks, partial unique indexes, DB-level role privilege separation, and `BEFORE UPDATE OR DELETE` PL/pgSQL triggers.
4. **Uniform Typing Across Stack:** Reduces contract drift between DB, API validation, domain logic, compliance tests (`KONFIG-10`), and responsive UI.

---

## 2. Definitive Selected Stack Baseline

| Layer | Selected Technology | Pinned Version Constraint | Scope Classification | Primary Responsibility |
|---|---|---|---|---|
| **Runtime** | **Node.js LTS** | `22.x` (`>=22.12.0 <23.0.0`) | Production & Dev | Server runtime with native `node:crypto`, `Intl.DateTimeFormat`, Web/Fetch APIs |
| **Language** | **TypeScript** | `5.7.x` (`strict: true`) | Production (compiled) & Dev | Static type safety across backend, frontend, worker, and compliance suite |
| **Backend Framework** | **Fastify** | `5.2.x` | Production | High-throughput HTTP API, schema hooks, plugin encapsulation, static asset serving |
| **Frontend Framework** | **React + React Router** | React `19.0.x`, Router `7.x` | Production (bundled) | Responsive Indonesian SPA supporting 4-step attendance, camera/GPS, and admin portals |
| **UI Styling & Build** | **Tailwind CSS + Vite** | Tailwind `4.0.x`, Vite `6.1.x` | Dev (build-time bundled) | Mobile-first responsive UI tokens (`UI_UX_SPECIFICATION.md`), strict CSP-friendly bundle |
| **Database Engine** | **PostgreSQL** | `17.x` (`>=17.2 <18.0`) | Production & Dev | Primary ACID store, `TIMESTAMPTZ`, partial unique indexes, `PL/pgSQL` append-only triggers |
| **DB Driver & Query/ORM** | **`pg` (`node-postgres`) + Drizzle ORM** | `pg 8.13.x`, `drizzle-orm 0.39.x` | Production | Parameterized SQL, explicit `.transaction()` + `.for('update')` row locking, zero binary engine overhead |
| **Schema Migrations** | **`drizzle-kit` + Custom SQL Migrator** | `drizzle-kit 0.30.x` | Production (upgrade step) | Versioned SQL migrations including DB roles, triggers, partial indexes, and `locked_rules_level` check |
| **Validation** | **Zod** | `3.24.x` | Production | Canonical API input validation, `.env` strict schema (`KONFIG-05`), Class B Safe Bounds validation (`KONFIG-04`) |
| **PIN & Password Hashing** | **`@node-rs/argon2`** | `2.0.x` | Production | Native Rust Argon2id hashing with external secret pepper (`SEC-001`) |
| **TOTP & QR Enrollment** | **`otpauth` + `qrcode`** | `otpauth 9.3.x`, `qrcode 1.5.x` | Production | RFC 6238 SHA-1/6-digit TOTP verification & offline local SVG/DataURL QR generation (no external Google Charts API) |
| **Image Validation & Normalization** | **`sharp` (libvips)** | `0.33.x` | Production | Magic-byte/decode verification, dimension check, EXIF/polyglot stripping, canonical JPEG normalization (`GAP-18`) |
| **HTTP Security Plugins** | **`@fastify/helmet`, `@fastify/cookie`, `@fastify/multipart`** | Fastify 5 compatible (`helmet 13.x`, `cookie 11.x`, `multipart 9.x`) | Production | Security headers (strict CSP), `HttpOnly; Secure; SameSite=Strict` cookies, bounded `2 MB` selfie uploads |
| **Crypto & Envelope Encryption** | **Node.js `node:crypto` (Built-in OpenSSL 3)** | Built-in | Production | `SHA-256` dual hash chains, `AES-256-GCM` photo/TOTP encryption, `randomBytes(32)` tokens, `timingSafeEqual` |
| **Geolocation & Camera (Client)** | **Browser Geolocation API & `MediaDevices.getUserMedia` + HTML5 `<canvas>`** | Web Standards | Production (Browser) | Fresh high-accuracy GPS polling (`timeout: 30000, maximumAge: 0`) & live camera stream capture without `<input type="file">` |
| **Date/Timezone Processing** | **`luxon`** | `3.5.x` | Production | Safe IANA timezone conversions (`Asia/Jakarta`, `Asia/Makassar`, `Asia/Jayapura`) for `Tanggal Sesi` and shift windows |
| **CSV Generation** | **Internal RFC 4180 Streaming Serializer** | In-repo module | Production | Lightweight deterministic CSV writer with formula-injection neutralization (`RIWAYAT-11`) & UTF-8 BOM |
| **Email Transport** | **`nodemailer`** | `6.10.x` | Production | TLS SMTP delivery exclusively via DB outbox worker for `INTEGRITAS-07` & `NOTIF-02` |
| **Structured Logging** | **`pino`** | `9.6.x` | Production | High-speed JSON operational logs with hardcoded `redact` paths excluding PINs, passwords, tokens, and TOTP secrets (`AUDIT-08`) |
| **Background Scheduling** | **`node-cron` + PostgreSQL Advisory Locks** | `node-cron 3.0.x` | Production (`worker` entrypoint) | Triggers `00:05` checkpoint, `00:15` inactivity scan, weekly integrity/photo-sample/master reports, daily `KONFIG-10` check |
| **Package Manager** | **`pnpm`** | `9.15.x` (`corepack` pinned) | Dev / CI Build | Strict deterministic `pnpm-lock.yaml`, reproducible builds (`KONFIG-09` checksum manifest) |
| **Unit, Integration & Compliance Tests** | **`vitest`** | `3.0.x` | **Production (`KONFIG-10` runner)** & Dev | Executes dev/CI suites AND the isolated Class C `KONFIG-10` Compliance Self-Check on startup/daily |
| **End-to-End Browser Tests** | **`@playwright/test`** | `1.50.x` | Dev-only | Automated Chromium/WebKit/Firefox E2E tests with virtual camera & geolocation spoofing fixtures |
| **Load & Concurrency Testing** | **`k6`** | `0.56.x` | Dev-only | Verifies `200 req/min` attendance throughput & `≤5s P95` latency (`NFR-001`) |
| **Reverse Proxy & TLS** | **Caddy 2 (or Nginx)** | Caddy `2.9.x` | Production Infra | Automatic HTTPS/TLS termination (`§12.1`), HTTP/2, static asset caching, reverse proxy to Fastify |
| **Containerization** | **Docker + Docker Compose** | Docker `27.x`, Compose `v2.32+` | Production & Dev | Reproducible 3-service stack (`app`, `worker`, `postgres`) + optional `caddy` |

---

## 3. Dependency Lifecycle Classification

### 3.1 Production Dependencies (Runtime Image)
`fastify`, `@fastify/helmet`, `@fastify/cookie`, `@fastify/multipart`, `@fastify/static`, `drizzle-orm`, `pg`, `zod`, `@node-rs/argon2`, `otpauth`, `qrcode`, `sharp`, `luxon`, `nodemailer`, `pino`, `node-cron`, `vitest` *(explicitly included in runtime image solely to execute `KONFIG-10` isolated Class C Compliance Self-Check suite without external network calls)*.

### 3.2 Optional Production Dependencies (Infra-Selectable)
- **`@aws-sdk/client-s3` (`3.x`):** Included **only if** the company configures S3-compatible external WORM Object-Lock storage for `INTEGRITAS-07` checkpoints or encrypted photos (`DEPLOYMENT.md`). Default single-node deployments use isolated local filesystem mounts.

### 3.3 Development-Only Dependencies (`devDependencies` excluded from prod image except `vitest`)
`typescript`, `tsx`, `vite`, `@vitejs/plugin-react`, `tailwindcss`, `@tailwindcss/vite`, `drizzle-kit`, `@playwright/test`, `eslint`, `prettier`, `@types/*`, `k6` (external CLI).

### 3.4 Explicitly Deferred Technologies (Out of Scope for v1.2)
- **React Native / Flutter / Kotlin / Swift:** Excluded (`PRD §4.2` — no native mobile apps).
- **Redis / Valkey / RabbitMQ / Kafka:** Unnecessary operational complexity; PostgreSQL row locks, `auth_rate_limits`, `sessions`, and `email_outbox` meet `200 req/min` cleanly inside a single ACID store.
- **OpenCV / Face-API / Biometric SDKs:** Excluded (`PRD §4.2` — no automated facial recognition).
- **SaaS Error Trackers / APM Agents (Sentry, Datadog, PostHog):** Excluded (`KONFIG-13` — zero outbound telemetry).

---

## 4. Evaluated and Rejected Alternatives

| Component | Rejected Alternative | Reason for Rejection |
|---|---|---|
| **Backend + Frontend** | Next.js Full-Stack (App Router / RSC) | Tight coupling of RSC serialization with Fastify/worker lifecycle; complicates running `KONFIG-10` compliance suite and `worker` daemon from one clean domain layer; unnecessary SSR overhead for an authenticated internal web app. |
| **Backend Language** | Go (`chi` + `sqlc`) | Strong runtime performance, but splits backend/frontend languages (duplicating Zod validation schemas, timezone/error models, and compliance fixtures) and adds cross-language friction for AI/full-stack contributors at `200 req/min` scale. |
| **Backend Framework** | NestJS | Heavy decorator/DI boilerplate and abstraction layers discouraged by Master Prompt §4.4; Fastify provides cleaner explicit module boundaries. |
| **Database Engine** | SQLite / MySQL 8 | SQLite lacks multi-process `app_user` vs `retention_maintainer` privilege isolation and row-level locking concurrency; MySQL lacks partial unique indexes (`WHERE status = ...`) and has weaker transactional DDL compared to PostgreSQL 17. |
| **Data Access Layer** | Prisma ORM | Ships a heavy Rust query engine binary complicating reproducible offline Docker builds and requires raw SQL workarounds for `SELECT ... FOR UPDATE`, partial indexes, and `BEFORE UPDATE` triggers; Drizzle + `pg` gives thin, transparent SQL control. |
| **Photo Storage** | Storing binary photos as `BYTEA` inside PostgreSQL | Bloats DB WAL, slows backups/restores (`NFR-003`), and couples personal media lifecycle directly with core database files (`POL-09`). |

---

## 5. Compatibility Matrix and Version Constraints

- **Node.js 22 LTS + `sharp` 0.33 + `@node-rs/argon2` 2.0:** Prebuilt N-API binaries must match container OS (`debian:bookworm-slim` preferred over `musl`/Alpine to avoid `sharp`/`argon2` glibc compatibility issues).
- **PostgreSQL 17 + `pg` 8.13:** Requires `pg_crypto` (optional) and built-in `TIMESTAMPTZ` + `Asia/Jakarta` / `Asia/Makassar` / `Asia/Jayapura` IANA zone tables synchronized with host `tzdata`.
- **Browser Camera & Geolocation (`NFR-005`):** `navigator.geolocation` and `navigator.mediaDevices.getUserMedia` strictly require a **Secure Context (`HTTPS`)** in all supported browsers (Chrome, Edge, Safari, Firefox); local development uses `localhost`, production mandates TLS via Caddy/Nginx.
- **TOTP QR Generation:** Rendered entirely locally via `qrcode` into SVG/DataURL; external image APIs are forbidden (`KONFIG-13`).
