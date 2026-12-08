# Testing and Verification Strategy (`TESTING_STRATEGY.md`)

**Authoritative Owner:** Test Pyramid, Verification Mapping, Compliance Self-Check Suite, Concurrency/Load Verification, and Quality Gates  
**Cross-References:** [`SRS.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/SRS.md), [`ADR-004`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/adr/ADR-004-compliance-self-check-and-safe-mode.md)

---

## 1. Testing Pyramid and Tooling

| Test Level | Tooling | Scope & Execution Cadence | Target Coverage |
|---|---|---|---|
| **Unit Tests** | `Vitest` | Pure domain functions in `shared/*` and module validators: PIN anti-pattern checks (`AUTH-01`), Haversine distance (`LOKASI-02`), Class B Safe Bounds (`KONFIG-04`), canonical SHA-256 hash serialization, CSV formula injection escaping (`RIWAYAT-11`), `KOREKSI-04/07` routing & date rules, `ANOMALI-01..10` rule evaluators. Runs on every commit (<5 s). | ≥95% line/branch on `shared/` & domain rule calculators |
| **Integration Tests (Real PostgreSQL 17)** | `Vitest` + real PG container | Exercises Fastify routes + Drizzle queries + PL/pgSQL triggers + RBAC guards + `chain_heads` locking + `sharp` image validation + AEAD photo round-trip + fail-closed `audit_logs` rollback (`AUDIT-07`). Runs in CI on every PR. | 100% of API endpoints & all 16 `Appendix B` rejection paths |
| **Concurrency & Race Tests** | `Vitest` parallel `Promise.all` against PG | Verifies `VALID-06`, `ABSEN-04`, `DB-001`, `DB-002`: simultaneous Stage 1/2 across tabs (`1` commit, `N-1` rejections), simultaneous Supervisor + escalated HR approval (`first wins`), concurrent writes across `attendance_events` & `audit_logs` (`0` deadlocks, `0` seq gaps). | Zero race-condition leaks across 50× concurrent bursts |
| **Compliance Self-Check Suite (`KONFIG-10`)** | `Vitest` against isolated `compliance_test` schema | **Production runtime gate:** verifies all `C1`–`C21` Class C rules on startup, post-upgrade, and daily via worker. Any failure forces `Safe Mode` (`SISTEM-MODE-AMAN`). | 100% of `C1`–`C21` invariants |
| **Security & Tamper Tests** | `Vitest` + SQL fault scripts | Tests `app_user` `UPDATE`/`DELETE` rejection (`DB-003`), direct DBA-role row mutation detection via `POST /integrity/verify` (`Tidak Utuh + seq`), missing checkpoint detection (`Tidak Dapat Diverifikasi`), cross-site Supervisor IDOR (`403`), employee CSV export (`403`), `PIN_CHANGE_ONLY` bypass attempts (`403`), self-approval attempts (`403`). | 100% of `M1`–`M18` controls (`PRD §13`) |
| **End-to-End Browser Tests** | `Playwright` (Chromium, WebKit, Firefox) | Tests mobile (`390×844`) & desktop (`1280×800`) flows with Playwright fake media stream (`--use-fake-device-for-media-stream`) & `context.setGeolocation()`: 4-step Check-in, overnight Check-out, denied GPS rejection (`LOKASI-IZIN-DITOLAK`), device registration (`AUTH-10`), `Susulan` & `Koreksi` approval, Auditor Verification UI. | Core critical user flows across Chrome/Safari/Firefox engines |
| **Load & Performance Tests** | `k6` | Validates `NFR-001` (`200 attendance submissions/minute` sustained + burst with realistic ~250 KB JPEGs & Argon2id auth) ensuring Stage 2 `P95 ≤ 5.0 s`. Executed pre-release & after DB/crypto tuning. | `P95 ≤ 5.0 s` @ `≥200 req/min`, error rate `0%` |

---

## 2. Critical Acceptance Test Scenarios (`PRD §16` Traceability)

| Test Case ID | Traces To | Scenario & Expected Result |
|---|---|---|
| `TEST-AUTH-01` | `AUTH-01..05`, `M16` | Nonexistent ID, wrong PIN, and `INACTIVE` ID return identical HTTP 401 `IDENTITAS-GAGAL`; 5 consecutive wrong PINs return HTTP 423 `AKUN-TERKUNCI` (15m); 3 lockouts in 24h require HR Admin reset; 10th wrong PIN on device / 30th on IP returns HTTP 429 `PERANGKAT-DIBATASI`. |
| `TEST-DEV-01` | `AUTH-07..11`, `M1`, `M10` | Unregistered device creates 1 deduplicated `PENDING` request post-PIN check (`PERANGKAT-BELUM-TERDAFTAR`); approving at max devices (`2`) requires revoking 1 old device; foreign token returns `PERANGKAT-TERIKAT-LAIN` & audits both IDs; HR reset temp PIN rejected on unregistered device. |
| `TEST-ABSEN-01` | `ABSEN-02`, `07`, `08`, `LOKASI-01..04`, `FOTO-01..04` | Stage 1 fails if GPS denied (`LOKASI-IZIN-DITOLAK`), accuracy `>50m` (`LOKASI-AKURASI`), or distance `>100m` (`LOKASI-LUAR-RADIUS`) without photo prompt. Stage 2 rejects reused/expired `Token Absen` (`TOKEN-TIDAK-VALID`), rejects non-image payload (`FOTO-GAGAL`), and discards photo file on any post-upload failure. |
| `TEST-VALID-01` | `VALID-01..09`, `ABSEN-06` | `22:00` Day 1 check-in + `06:00` Day 2 check-out resolves to `COMPLETE` session with `Tanggal Sesi = Day 1`; open session >16h rejects check-out (`TIDAK-ADA-SESI-TERBUKA`) and computes `INCOMPLETE`; check-out validates against check-in site coords even after employee transfer. |
| `TEST-KOREKSI-01` | `KOREKSI-01..14`, `MASTER-10` | Self-approval/subject-approval returns 403; `Susulan` rejects ineligible code (`SESI-TERBUKA-ADA`) & duplicate reuse (`409`); retroactive conflict auto-rejects; locked period approval leaves prior totals frozen and appears under `Penyesuaian` in open period. |
| `TEST-INTEG-01` | `INTEGRITAS-01..11`, `AUDIT-07`, `FOTO-06` | `app_user` `DELETE`/`UPDATE` fails at DB level; superuser tampering flags `Tidak Utuh` with exact tampered `seq`; deleted retention photo past 12m keeps `photo_hash` verifiable; simulated audit write failure rolls back parent attendance commit (`AUDIT-07`). |
| `TEST-KONFIG-01` | `KONFIG-04..12`, `MASTER-05..09` | Unknown `.env` key aborts startup; out-of-bounds Class B value rejected & audited; Class B loosening waits for 2nd HR Admin; lowering `locked_rules_level` aborts update; `KONFIG-10` induced failure switches system to `SISTEM-MODE-AMAN`; dropping active HR Admins `<2` or Auditors `<1` returns `409`. |

---

## 3. Release Quality Gates

A release candidate cannot ship unless:
1. All Unit, Integration, Concurrency, and Security/Tamper suites pass 100% with zero skipped assertions.
2. `KONFIG-10` Compliance Self-Check passes 100% on a clean upgraded database from the previous release (`KONFIG-12` migration drill).
3. Playwright E2E suite passes across Chromium and WebKit viewports.
4. Deterministic build manifest (`core_checksum`) is generated and archived alongside release artifacts (`KONFIG-09`).
