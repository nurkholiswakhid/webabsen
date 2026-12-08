# API Specification (`API_SPECIFICATION.md`)

**Authoritative Owner:** HTTP Endpoints, Request/Response Contracts, Validation Precedence, and Endpoint RBAC  
**Cross-References:** [`ERROR_HANDLING.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/ERROR_HANDLING.md), [`DATA_DICTIONARY.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/DATA_DICTIONARY.md), [`SECURITY.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/SECURITY.md)

---

## 1. Global API Conventions

- **Base Prefix:** `/api/v1` (strictly HTTPS in production).
- **Content-Type:** `application/json; charset=utf-8` (except `POST /attendance/stage2` `multipart/form-data`, `GET /attendance/photos/:eventId` `image/jpeg`, and `GET /*/export.csv` `text/csv; charset=utf-8`).
- **Authentication & CSRF:** Cookie-based server sessions (`__Host-webabsen-sid`, `HttpOnly; Secure; SameSite=Strict`) + CSRF check requiring `X-Requested-With: XMLHttpRequest` (or verified Origin/Referer) on all state-changing `POST`/`PUT`/`PATCH`/`DELETE` requests.
- **Validation:** Every request undergoes strict Zod validation (`API-001`) before entering domain services.
- **Success Envelope:** `{ "data": <payload>, "meta": { "server_time": "...", "pagination": ... } }`.

---

## 2. Deterministic Attendance Validation Precedence (`GAP-17`)

To ensure uniform error reporting and audit reason codes across clients and tests:

**Stage 1 (`POST /api/v1/attendance/stage1`):**
1. Valid `EMPLOYEE_ATTENDANCE` / `EMPLOYEE_PORTAL` session (`401`) & not `PIN_CHANGE_ONLY` (`403`).
2. Active privacy consent (`last_privacy_notice_version == active`, `403` `PRIVACY_CONSENT_REQUIRED`).
3. System not in Safe Mode (`503` `SISTEM-MODE-AMAN`, logged as `Berhak Susulan = Ya`).
4. Valid active registered device cookie bound to `employee_user_id` (`PERANGKAT-BELUM-TERDAFTAR` / `PERANGKAT-TERIKAT-LAIN`).
5. Lock employee row `FOR UPDATE`; verify `employee_status == ACTIVE`.
6. Verify Work Session rules (`VALID-01..04`: `SESI-TERBUKA-ADA`, `SUDAH-MASUK-TANGGAL-INI`, or `TIDAK-ADA-SESI-TERBUKA`).
7. Validate client geolocation status & accuracy & distance (`LOKASI-IZIN-DITOLAK` → `LOKASI-GPS-NONAKTIF` → `LOKASI-AKURASI` → `LOKASI-LUAR-RADIUS`).

**Stage 2 (`POST /api/v1/attendance/stage2`):**
1. Session + Safe Mode (`SISTEM-MODE-AMAN`) + Device binding (`PERANGKAT-*`).
2. Multipart parsing & photo structural validation (`FOTO-GAGAL` — max `2 MB`, valid JPEG/PNG/WebP, `≥320×240`).
3. Lock employee & `Token Absen` `FOR UPDATE`: verify existence, unused, unexpired (`TOKEN-TIDAK-VALID`).
4. Re-validate `employee_status == ACTIVE`, `VALID-01..04`, and Stage 2 fresh GPS (`LOKASI-*`).
5. Commit `attendance_events` + `attendance_photos` + `audit_logs` atomically, revoke employee session (`AUTH-14`), return `201 Created` (`ABSEN-05`). *(Any failure post-upload discards the photo blob immediately per `FOTO-04`.)*

---

## 3. Endpoint Inventory

### 3.1 One-Time Installer Bootstrap (`KONFIG-11`)

| Method & Path | Auth / Role | Request Body | Response / Behavior |
|---|---|---|---|
| `GET /setup/status` | Public | — | Returns `{ setup_completed: boolean }`. Never leaks company details post-setup. |
| `POST /setup/initialize` | `setup_token` | `{ company_name, reporting_timezone, hr_admins[>=2], auditors[>=1], sites[>=1] { code, name, lat, lng, radius_m, timezone, shifts[>=1], supervisor_usernames[>=1] }, supervisors[>=1], initial_employees[] }` | Validates minimums (`MASTER-09`), creates records (`employees` start `PENDING_CONFIRMATION` per `GAP-02`), issues one-time staff TOTP/password onboarding tokens, seals setup (`410 Gone` permanently thereafter). |

### 3.2 Authentication & Sessions (`AUTH-01`–`AUTH-14`)

| Method & Path | Auth / Role | Key Request Fields | Key Response / Rules |
|---|---|---|---|
| `POST /auth/employee/login` | Public | `{ employee_code, pin, client_device_attrs }` | Rate-limited (`AUTH-05`); checks lockout (`AUTH-04`); binds/checks `__Host-webabsen-device`; sets session cookie (`PIN_CHANGE_ONLY` if temp PIN, else `EMPLOYEE_ATTENDANCE`). Returns status, `must_change_pin`, `privacy_consent_required`, unread notification count. |
| `POST /auth/employee/change-pin` | Employee (`PIN_CHANGE_ONLY` or Active) | `{ current_pin, new_pin }` | Enforces length & anti-pattern rules (`AUTH-01`); clears `must_change_pin`; auto-registers device #1 on initial `AUTH-08` activation. |
| `POST /auth/employee/privacy-consent` | Employee | `{ notice_version }` | Records acceptance of active `privacy_notice_version` (`FOTO-08`). |
| `POST /auth/staff/login` | Public | `{ username, password, totp_code? }` | Verifies Argon2id password + common password/lockout (`AUTH-12`) + TOTP (or recovery code `SYS-002`); sets `STAFF_PORTAL` cookie. |
| `POST /auth/staff/totp/enroll/start` | Staff (authenticated) | `{}` | Generates TOTP secret + local QR SVG (`qrcode`) before confirmation (`AUTH-12`). |
| `POST /auth/staff/totp/enroll/confirm` | Staff (authenticated) | `{ totp_code }` | Verifies initial TOTP code, enables TOTP, and returns 8 one-time recovery codes (`SYS-002`). |
| `POST /auth/staff/auditor-reset/request` | Public | `{ username_or_email }` | Always returns generic 202; emails single-use 30-min reset token if active Auditor (`AUTH-13`), alerts all Auditors. |
| `POST /auth/staff/auditor-reset/confirm` | Public | `{ token, new_password, recovery_code? }` | Validates token + password policy (`≥12 chars`); resets Auditor password (`AUTH-13`); audited. |
| `POST /auth/logout` | Any Authenticated | — | Revokes server session immediately and clears cookie. |

### 3.3 Registered Devices (`AUTH-09`–`AUTH-11`)

| Method & Path | Auth / Role | Behavior |
|---|---|---|
| `GET /devices` | Employee (self), Supervisor (site), HR Admin (all) | Lists active/revoked devices & pending `AUTH-10` requests within caller scope. |
| `POST /devices/requests/:id/approve` | Supervisor (site), HR Admin (if subject is Supervisor or no other Supervisor) | Body `{ revoke_device_id?, reason }`; requires `revoke_device_id` when active count `== max`; issues device token cookie binding on next login; audited. |
| `POST /devices/requests/:id/reject` | Same as above | Body `{ reason }` (`≥10 chars`); audited & employee notified. |
| `POST /devices/:id/revoke` | Supervisor (site), HR Admin | Body `{ reason }` (`≥10 chars`); revokes device immediately (`AUTH-11`). |

### 3.4 Attendance Check-In / Check-Out & Photo Access (`ABSEN-*`, `LOKASI-*`, `FOTO-*`)

| Method & Path | Auth / Role | Request | Response |
|---|---|---|---|
| `GET /attendance/status` | Employee | — | Returns open/latest session (`ABSEN-03`), Effective Site name/timezone, and permitted action (`CHECK_IN` / `CHECK_OUT` / disabled reason `ABSEN-01`). |
| `POST /attendance/stage1` | Employee | `{ intended_type: "CHECK_IN" \| "CHECK_OUT", gps_status: "OK" \| "DENIED" \| "UNAVAILABLE", lat?, lng?, accuracy_m? }` | Validates Stage 1 rules; issues `{ attendance_token, expires_at, site_name, site_timezone }` or logs & returns `Appendix B` rejection (incl. `LOKASI-IZIN-DITOLAK`/`LOKASI-GPS-NONAKTIF` so failed GPS yields a `Susulan`-eligible attempt `RIWAYAT-14`). |
| `POST /attendance/stage2` | Employee (`multipart/form-data` or `application/json` when reporting GPS failure pre-photo) | `attendance_token`, `gps_status`, `lat?`, `lng?`, `accuracy_m?`, `photo?` (file binary ≤2MB) | Validates Stage 2 (if client Stage 2 GPS fails, reports `gps_status` to audit `LOKASI-*` for `Susulan` and invalidates token), commits atomic event+photo+audit, revokes employee session (`AUTH-14`), returns `201 Created` `{ event_id, event_type, server_timestamp_local, timezone_label, employee_name, site_name }`. |
| `GET /attendance/photos/:eventId` | Owner Employee, Site Supervisor (event site), HR Admin, Auditor | — | Streams decrypted JPEG; logs `PHOTO_VIEWED` when viewer ≠ owner (`FOTO-05`); returns `410 RETENTION_DELETED` after retention purge (`FOTO-06`). |

### 3.5 History, Recap, and Sanitized Export (`RIWAYAT-01`–`14`)

| Method & Path | Auth / Role | Parameters / Behavior |
|---|---|---|
| `GET /history/sessions` | All (role-scoped `RIWAYAT-10`) | Query: `start_date`, `end_date` (max 366d), `site_id?`, `page` (50/page). Returns `sessions[]`, `summary { hadir, sudah_pulang, belum_pulang }`, newest-first (`RIWAYAT-06`). |
| `GET /history/rejected-attempts` | Employee (self), Supervisor (site), HR Admin, Auditor | Query: `start_date`, `end_date`, `site_id?`, `page`. Includes `eligible_for_makeup` boolean (`RIWAYAT-14`). |
| `GET /history/recap` | Supervisor (site), HR Admin, Auditor | Query: `year_month` (`YYYY-MM`), `site_id?`. Returns period status (`OPEN`/`LOCKED`), per-employee counts & durations (`RIWAYAT-12`), and separate `adjustments[]` from locked prior periods (`RIWAYAT-13`). |
| `GET /history/export.csv` | Supervisor (site), HR Admin, Auditor (`403` for Employee) | Same filters; streams RFC 4180 CSV with mandatory 8 columns + formula-injection neutralization (`RIWAYAT-11`); writes `AUDIT-05` export entry. |

### 3.6 Corrections & Absensi Susulan (`KOREKSI-01`–`14`)

| Method & Path | Auth / Role | Request / Behavior |
|---|---|---|
| `GET /requests` | Employee (self), Supervisor (site + pending queues), HR Admin (escalated/HR queues), Auditor (read-only) | Filter by `status`, `type`, `site_id`. |
| `POST /requests/correction` | Employee (active self), Supervisor (site employee) — `403` HR Admin | `{ session_checkin_event_id, proposed_checkin_at?, proposed_checkout_at?, reason (>=20 chars) }`. Validates `KOREKSI-04`, `08`, single pending limit (`GAP-14`), computes approver route (`KOREKSI-07`). |
| `POST /requests/makeup` | Employee (active self), Supervisor (site employee) — `403` HR Admin | `{ source_audit_log_id, reason (>=20 chars) }`. Validates `Berhak Susulan = Ya`, ≤3d (`KOREKSI-08`), unused attempt (`KOREKSI-09`). |
| `POST /requests/:id/approve` | Assigned Site Supervisor or HR Admin (`KOREKSI-07`, `11`) | `{ approver_statement, verification_source }`. Enforces `approver != submitter && != subject`; checks `Safe Mode = false`; applies `FOR UPDATE`; runs `KOREKSI-09e` for Susulan; writes `CORRECTION`/`MAKEUP` event & locked-period `Penyesuaian` flag. |
| `POST /requests/:id/reject` | Same as above | `{ reason (>=10 chars) }`. |
| `POST /requests/:id/cancel` | Original `submitter_user_id` | Cancels while `PENDING` (`KOREKSI-12`). |

### 3.7 Anomaly Review & Photo Sampling (`ANOMALI-01`–`10`, `FOTO-07`)

| Method & Path | Auth / Role | Behavior |
|---|---|---|
| `GET /anomalies/flags` | Supervisor (site), HR Admin, Auditor (read-only) | Filter by `review_status`, `anomaly_type`, `site_id`, `overdue_only` (`>7d` highlight). |
| `POST /anomalies/flags/:id/review` | Supervisor (site), HR Admin | `{ review_status: "REVIEWED_NORMAL" \| "REVIEWED_ACTION_NEEDED", notes }`. Blocks `reviewer == subject` (`ANOMALI-05`). |
| `GET /anomalies/photo-samples` | Supervisor (site), HR Admin, Auditor | Lists weekly 5% sample batches & photos (`FOTO-07`). |
| `POST /anomalies/photo-samples/:id/review` | Supervisor (site, `≠ subject`), HR Admin (fallback `GAP-03`) | `{ status: "MATCH" \| "MISMATCH", notes? }`. `MISMATCH` auto-creates `PHOTO_SAMPLE_MISMATCH` flag. |

### 3.8 Master Data, Governance, Config, Integrity, Audit, and Notifications

| Domain | Endpoints | Auth / Rules |
|---|---|---|
| **Master (`MASTER-*`)** | `GET/POST/PATCH /master/employees`, `POST /master/employees/:id/confirm-existence` (**Supervisor**, issues 1-time initial PIN `AUTH-08`), `POST /master/employees/:id/reissue-initial-pin` (Supervisor `AUTH-08`), `POST /master/employees/:id/reset-pin` (HR Admin, 1-time temp PIN), `POST /master/employees/:id/deactivate`, `POST /master/employees/:id/reactivate`, `GET/POST/PATCH /master/sites`, `POST /master/sites/:id/deactivate`, `POST/PATCH /master/sites/:id/shifts`, `PUT /master/sites/:id/supervisors`, `GET/POST /master/assignments`, `GET/POST /master/staff` (Supervisor direct; HR/Auditor via `governance_approval_requests`), `POST /master/staff/:id/reset-password`, `POST /master/staff/:id/reset-totp`, `POST /master/staff/:id/deactivate`, `POST /master/periods/:yearMonth/lock`, `GET /master/weekly-reports`, `POST /master/weekly-reports/:id/acknowledge` (Auditor). | Server enforces ≥10-char reason, dual-HR approval for coordinates/radius-increase/HR/Auditor lifecycle (`MASTER-07/08`, `LOKASI-06`), minimum role counts (`MASTER-09`), and shift duration vs `work_session_max_hours` (`A.2`). |
| **Config & Governance (`KONFIG-*`)** | `GET /config/active`, `GET /config/history` (HR Admin, Auditor), `PUT /config/class-a` (HR Admin), `POST /config/class-b` (applies tightening immediately; creates `PENDING` `governance_approval_requests` on loosening/two-way), `GET /governance/requests`, `POST /governance/requests/:id/approve` / `reject` (2nd HR Admin `≠ proposer`), `POST /governance/dev-access` (create/approve ≤7d window), `GET /diagnostic/health` (available only with active dev-access token `KONFIG-14`). | Safe Bounds validated via Zod (`KONFIG-04`); non-retroactive `settings_version` (`KONFIG-08`). |
| **Integrity & Audit (`INTEGRITAS-*`, `AUDIT-*`)** | `GET /integrity/status` (`KONFIG-09` version, checksum, `locked_rules_level`, Safe Mode, last compliance run, checkpoints), `POST /integrity/verify` (Auditor only `INTEGRITAS-04`), `POST /integrity/restore-incidents/:id/acknowledge` (Auditor `INTEGRITAS-09`), `GET /audit-logs`, `GET /audit-logs/export.csv` (HR Admin, Auditor). | Strict read-only enforcement for Auditor across operational data (`§6.2`). |
| **Notifications (`NOTIF-01`)** | `GET /notifications`, `POST /notifications/:id/read` | Scoped strictly to authenticated `user_id`. |
