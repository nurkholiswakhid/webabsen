# Implementation Plan (`IMPLEMENTATION_PLAN.md`)

**Authoritative Owner:** Dependency-Ordered Development Roadmap, Milestones, and Checkpoints  
**Cross-References:** [`SRS.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/SRS.md), [`TESTING_STRATEGY.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/TESTING_STRATEGY.md), [`PRD.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/PRD.md) (§11 Pre-Production Gates)

*Execution Precondition: Do not deploy to production until open business/legal gates (`OPEN-01`–`OPEN-09` in `PRD.md §11`) are signed off by stakeholders.*

---

## Phase Overview and Dependencies

| Phase | Title | Prerequisites | Primary Requirements | Exit / Verification Checkpoint |
|---|---|---|---|---|
| **P0** | Pre-Build Gate & Decision Closure | Phase 1–5 Docs + Audit | `OPEN-01..09` | Stakeholder sign-off on v1.2 baseline, `GAP-02/03/10`, and `200 req/min` capacity target |
| **P1** | Repo Init, Env Guard & Build Manifest | P0 | `KONFIG-01`, `05`, `09`, `13`, `TECH_STACK` | TypeScript strict project compiles; strict `.env` validator aborts on unknown/business keys; zero telemetry verified |
| **P2** | PostgreSQL Roles, Schema & Append-Only Triggers | P1 | `DB-001..003`, `INTEGRITAS-01`, `03`, `05`, `11` | Migrations apply cleanly on PG 17; `app_user` `UPDATE`/`DELETE` fails via permissions & trigger tests; `compliance_test` schema provisions cleanly |
| **P3** | Shared Domain, Crypto, Audit & Hash-Chain Core | P2 | `INTEGRITAS-03`, `10`, `AUDIT-01..08`, `SEC-001`, `002` | `Argon2id`+pepper, `AES-256-GCM`, canonical SHA-256 chain unit tests & `AUDIT-07` fail-closed rollback integration tests pass |
| **P4** | Config Engine, Governance & Compliance Self-Check | P3 | `KONFIG-03..12`, `C1–C21` | Class B Safe Bounds enforced; invalid startup config falls back cleanly; downgrade rejected; `KONFIG-10` triggers Safe Mode on injected fault |
| **P5** | Auth, TOTP, Rate Limits & Registered Devices | P3, P4 | `AUTH-01..14`, `SYS-001`, `002`, `SEC-003` | `TEST-AUTH-01` & `TEST-DEV-01` pass (lockout, device/IP throttling, `HttpOnly` device binding, `PIN_CHANGE_ONLY`, TOTP recovery codes) |
| **P6** | Master Data, Confirmations & Bootstrap Installer | P4, P5 | `MASTER-01..10`, `KONFIG-11` | `KONFIG-11` closes permanently post-setup; `MASTER-05` face-to-face Supervisor PIN flow works; minimum role counts (`2/1/1`) & dual-HR approvals enforced |
| **P7** | Two-Stage Attendance, GPS & Live Camera Capture | P5, P6 | `ABSEN-01..10`, `VALID-01..10`, `LOKASI-01..08`, `FOTO-01..08` | `TEST-ABSEN-01`, `TEST-VALID-01`, 50× concurrency burst tests (`VALID-06`), and rejected-photo purge tests pass |
| **P8** | History, Recap, Adjustments & Sanitized CSV Export | P7 | `RIWAYAT-01..14`, `FOTO-05` | Role-scoped filters, `Belum Pulang`/`Tidak Lengkap` labels, CSV formula neutralization (`=+-@`), and `AUDIT-05` verified |
| **P9** | Correction & Absensi Susulan Workflows | P7, P8 | `KOREKSI-01..14` | `TEST-KOREKSI-01` passes (deadlines, `Susulan` eligibility, concurrent approval first-wins, locked-period `Penyesuaian`) |
| **P10** | Anomaly Detection & Weekly Photo Sampling | P7, P9 | `ANOMALI-01..10`, `FOTO-07` | All 10 anomaly triggers (incl. overnight shifts `ANOMALI-03`), deduplicated `ANOMALI-08` sweep, and 5% sample review verified |
| **P11** | Checkpoints, Integrity Verification & Notifications | P3, P6, P10 | `INTEGRITAS-04`, `07`, `09`, `11`, `MASTER-06`, `NOTIF-01..04` | `TEST-INTEG-01` passes (`00:05` checkpoint external file + SMTP email, tamper `Tidak Utuh + seq`, annual anchor pruning) |
| **P12** | Frontend React SPA (`360px` – `1440px+`) | P5–P11 | `UI_UX_SPECIFICATION`, `NFR-004`, `005` | All routes implemented in Indonesian; 4-step attendance with `getUserMedia` + `getCurrentPosition`; mobile table card layouts |
| **P13** | Security Hardening & E2E Cross-Browser Verification | P12 | `M1–M18`, `SECURITY.md`, `TESTING_STRATEGY` | Zero high/critical vulns; Playwright suite passes on Chromium, WebKit, Firefox; `k6` load test achieves `P95 ≤ 5s` @ `200 req/min` (`NFR-001`) |
| **P14** | UAT, Production Manifest, & Operational Verification | P0, P13 | `PRD §16`, `§17`, `DEPLOYMENT.md` | Legal retention (`OPEN-02`) & prod sites (`OPEN-03`) loaded; backup/restore drill & signed checksum manifest verified; Stakeholder UAT sign-off |

---

## Detailed Task Breakdown Highlights & Measurable Completion Criteria

- **Task P2.3 — Append-Only DB Hardening (`DB-003`):** Implement `migrations/0003_append_only_triggers.sql` revoking `UPDATE, DELETE` from `app_user` on `attendance_events`, `audit_logs`, and `chain_segment_anchors` plus `BEFORE UPDATE OR DELETE` trigger. *Done when:* automated integration test executing `UPDATE`/`DELETE` as `app_user` throws PostgreSQL permission + trigger errors.
- **Task P7.2 — Stage 2 Atomic Transaction (`ABSEN-07`, `10`, `DB-002`):** Implement `sharp` re-encoding + `AES-256-GCM` write outside DB TX, followed by ordered locks (`employees` → `attendance_tokens` → `chain_heads[ATTENDANCE_EVENTS]` → `chain_heads[AUDIT_LOGS]`), with temp-file cleanup on rollback. *Done when:* `k6` 200 req/min test completes with `0` deadlocks, `0` orphan photos, and `P95 ≤ 5.0 s`.
- **Task P11.2 — Integrity Verification Engine (`INTEGRITAS-04`, `07`, `09`):** Implement streaming verification joining `chain_segment_anchors`, `attendance_events`, `audit_logs`, and external checkpoints; return `Utuh`, `Tidak Utuh` + first corrupted `seq`, or `Tidak Dapat Diverifikasi`. *Done when:* tampering row `N` via `postgres` role immediately yields `Tidak Utuh` reporting `seq = N`.
