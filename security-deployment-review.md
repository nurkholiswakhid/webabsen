# Security and Deployment Readiness Review

**Review date:** 2026-12-08
**Scope:** `docs/SECURITY.md`, `docs/DEPLOYMENT.md`, `docs/ENVIRONMENT_CONFIGURATION.md`, application configuration, dependencies, database hardening, and runtime startup.

## Verdict

**NOT PRODUCTION READY.**

The project must not be deployed to production. Required cryptographic controls, complete authorization surfaces, production packaging, backup/restore, worker jobs, Node 22 runtime, and a clean dependency audit are not yet verified or implemented.

## Acceptance Summary

| Area | Status | Evidence |
|---|---|---|
| PostgreSQL 17 schema and constraints | PASS | `pnpm db:validate` passed; append-only, role, overlap, radius, and chain tests passed |
| Strict environment validation | PASS | Unit tests passed; production startup rejected HTTP `APP_PUBLIC_ORIGIN` |
| CSRF/origin mutation guard | PASS after fix | State-changing cross-origin request without valid header/origin is rejected with 403 |
| Canonical API error handling | PASS | Protected routes return 401; malformed JSON returns 400 `VALIDATION_ERROR` |
| Dependency audit | FAIL | `pnpm audit --json` returned vulnerabilities and exit code 1 |
| Node runtime target | FAIL | Host Node 24; project requires Node `>=22.12.0 <23.0.0` |
| Production container topology | FAIL | No Caddy/app/worker/PostgreSQL production Compose or Docker image artifacts |
| TLS and reverse proxy | FAIL | No Caddy configuration or production TLS setup |
| Cryptographic controls | FAIL | Employee/staff peppered Argon2, TOTP AES-GCM, photo AES-GCM/AEAD, and KEK handling are incomplete |
| Complete authorization model | FAIL | Full role/site/scope/Safe Mode matrix and every API endpoint are not implemented |
| Backup and restore readiness | FAIL | No restore drill evidence, encrypted backup automation, off-site checkpoint, or WORM checkpoint sink |
| Worker operations | FAIL | Worker entrypoint is still idle; checkpoint, anomaly, sampling, master report, and outbox jobs are absent |
| Production smoke/startup gate | FAIL | No KONFIG-10 startup gate, compliance database runner, health/readiness endpoint, or Caddy readiness dependency |

## Security Findings

### Critical

1. **Dependency vulnerabilities block release**
   - `pnpm audit --json` reported 3 critical, 32 high, 46 moderate, 5 low findings across 447 total dependencies.
   - Direct and transitive findings include Fastify, React Router, Vite/Vitest, Sharp, Nodemailer, Playwright, Drizzle, Zod, and static serving dependencies.
   - Exit code was 1. Production acceptance cannot pass until the affected approved dependencies are upgraded and retested.

2. **Cryptographic photo and identity controls are incomplete**
   - Photo persistence uses `DEFERRED-AEAD` and zero IV/tag placeholders instead of AES-256-GCM with a random DEK and `PHOTO_KEK`.
   - Employee/staff password verification does not use the external `AUTH_HASH_PEPPER`.
   - TOTP enrollment/confirmation/recovery, staff lockout, device-bound temp PIN, and dummy Argon2 verification are incomplete.
   - The deployed implementation must not claim `SEC-001`, `SEC-002`, or `SEC-003` compliance.

3. **Authorization and Safe Mode coverage is incomplete**
   - Core routes exist, but the complete API inventory and declarative role/site guards are not implemented.
   - Mutation routes do not consistently enforce Safe Mode.
   - There is no complete supervisor site scope, HR/Auditor restrictions, approval separation, or all endpoint-specific role checks.

### High

1. **Attendance Stage 2 and hash-chain behavior need production hardening**
   - Stage 2 stores normalized photo metadata but not AES-GCM ciphertext.
   - GPS and token checks exist, but full employee lock, canonical ordered chain locks, out-of-band photo I/O cleanup, audit fail-close, and checkout pairing need end-to-end verification.
   - Concurrency burst, race, audit rollback, and deadlock tests are not complete.

2. **Deployment topology is absent**
   - No production Dockerfile or four-service Compose topology exists.
   - No Caddy/TLS configuration, non-root app container, static SPA serving, or worker container is present.
   - The current Compose file is development-only and does not provide the documented off-DB photo/checkpoint volumes.

3. **Backup and restore criteria are unverified**
   - No automated encrypted DB/photo/checkpoint backup is defined.
   - No 6-month restore drill, RPO/RTO evidence, off-site WORM checkpoint, or Auditor restore acknowledgment workflow is implemented.

### Medium

1. **Node runtime mismatch**
   - All host checks ran on Node 24 while `package.json` requires Node 22.
   - A Node 22 build/test run is required on the target platform.

2. **Bundle and hardening size**
   - Production build emits a JavaScript bundle larger than 500 KB.
   - The application should use route splitting or an approved equivalent before final browser performance sign-off.

3. **Dependency advisory attribution is partial**
   - GitHub CLI advisory query could not run because `gh` was unauthenticated.
   - Local `pnpm audit` findings remain reproducible and authoritative for the current lockfile; they must be reconciled against the approved patch versions before release.

## Configuration Validation

- Strict Zod environment validation is active and rejects unknown keys.
- Production startup with `NODE_ENV=production` rejected the development `APP_PUBLIC_ORIGIN=http://localhost:5173` with a Zod error requiring HTTPS.
- Secret-bearing `.env` files are ignored by Git and not listed as tracked files.
- The development Compose file has loopback-only PostgreSQL publication on port 5433.
- No production secret store or key rotation procedure is implemented.

## Database Security Validation

- PostgreSQL 17.12 health check passed.
- Database migration and rerun-safe integrity fixture passed.
- Append-only table privilege tests passed where the database fixture exercised `app_user`.
- Chain sequence and previous-hash guard passed.
- The database role provisioning script grants the required development role assumptions, but the deployment scripts for production provisioning and least-privilege runtime startup are incomplete.

## Deployment Acceptance Blockers

1. Add and test production Caddy/app/worker/Postgres containers.
2. Add production TLS, non-root runtime, readiness, health, and dependency startup gates.
3. Implement KONFIG-10 compliance startup checks and Safe Mode.
4. Implement real Argon2 peppering, TOTP, AES-GCM photos, KEK handling, rate limits, and audit fail-close.
5. Complete all endpoint role/site authorization guards.
6. Add encrypted backup, restore drill, and external checkpoint implementation.
7. Upgrade vulnerable dependencies with a patch-level approval and rerun all tests.
8. Run and pass all tests under Node 22.
9. Run 50× attendance concurrency and 200 req/min load tests.
10. Obtain unresolved stakeholder/legal sign-offs listed in `docs/PRD.md`.
