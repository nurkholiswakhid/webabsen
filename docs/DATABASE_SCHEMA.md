# Database Schema Specification (`DATABASE_SCHEMA.md`)

**Authoritative Owner:** Persistent Data Model, Constraints, Indexes, Locking, Snapshots, and Append-Only Integrity  
**Target Engine:** PostgreSQL 17 (`TIMESTAMPTZ` everywhere; UTF-8 encoding)  
**Cross-References:** [`DATA_DICTIONARY.md`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/DATA_DICTIONARY.md), [`ADR-002`](file:///C:/Users/Nurkholis/Downloads/webabsen/docs/adr/ADR-002-cryptographic-hash-chain-and-checkpoints.md)

---

## 1. Entity Relationship Diagram

```mermaid
erDiagram
    users ||--o{ user_roles : "holds"
    users ||--o| employees : "extends"
    users ||--o{ totp_recovery_codes : "has"
    users ||--o{ sessions : "authenticates"
    sites ||--o{ site_shifts : "defines"
    sites ||--o{ site_supervisors : "supervised_by"
    users ||--o{ site_supervisors : "supervises"
    employees ||--o{ site_assignments : "assigned_via"
    sites ||--o{ site_assignments : "target"
    employees ||--o{ registered_devices : "owns"
    employees ||--o{ device_registration_requests : "requests"
    employees ||--o{ attendance_tokens : "receives"
    employees ||--o{ attendance_events : "records"
    sites ||--o{ attendance_events : "occurs_at"
    attendance_events ||--o| attendance_photos : "evidenced_by"
    attendance_events ||--o{ attendance_events : "pairs_or_corrects"
    attendance_requests }o--|| employees : "concerns"
    attendance_requests }o--o| attendance_events : "corrects_session"
    attendance_requests }o--o| audit_logs : "susulan_from"
    reporting_periods ||--o{ attendance_requests : "adjusts_if_locked"
    employees ||--o{ anomaly_flags : "flagged"
    photo_sample_batches ||--o{ photo_sample_reviews : "contains"
    attendance_events ||--o{ photo_sample_reviews : "sampled"
```

---

## 2. Database Privilege & Immutability Architecture (`DB-003`)

Three distinct PostgreSQL roles isolate runtime operations from migrations and annual retention pruning:
1. **`migrator_role`:** Schema owner used solely during deployment/upgrade scripts (`KONFIG-12`).
2. **`app_user`:** Least-privilege runtime role for API and Worker. Granted `SELECT, INSERT, UPDATE, DELETE` on mutable operational tables, **but strictly `SELECT, INSERT` ONLY on `attendance_events`, `audit_logs`, and `chain_segment_anchors`** (`REVOKE UPDATE, DELETE` enforced).
3. **`retention_maintainer`:** Dedicated privileged role invoked exclusively by the scheduled annual retention-pruning CLI/job (`INTEGRITAS-11`) via an explicit security-definer function/transaction that verifies integrity and writes `chain_segment_anchors` before deleting expired segment rows.

Defense-in-depth PL/pgSQL `BEFORE UPDATE OR DELETE` trigger (`prevent_append_only_mutation()`) is installed on `attendance_events`, `audit_logs`, and `chain_segment_anchors` (bypassable only via a session-local transaction variable restricted to the `retention_maintainer` pruning routine).

---

## 3. Core Tables Specification

### 3.1 Installation, Configuration, and Governance

#### `system_installation` (Singleton `id = 1`)
| Column | Type | Constraints | Description |
|---|---|---|---|
| `id` | `SMALLINT` | `PK, CHECK (id = 1)` | Enforces single row per installation |
| `company_name` | `TEXT` | `NOT NULL` | Set during `KONFIG-11` |
| `locked_rules_level` | `INTEGER` | `NOT NULL, CHECK (locked_rules_level >= 1)` | Monotonic Class C level (`KONFIG-12`) |
| `core_version` | `TEXT` | `NOT NULL` | Running release semver |
| `core_checksum` | `CHAR(64)` | `NOT NULL` | SHA-256 build manifest checksum (`KONFIG-09`) |
| `setup_completed_at` | `TIMESTAMPTZ` | `NULL` | Non-null permanently closes `KONFIG-11` installer |
| `setup_token_hash` | `CHAR(64)` | `NULL` | One-time installer token hash, nulled on completion |
| `safe_mode_active` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | True if `KONFIG-10` compliance check failed |
| `safe_mode_reason` | `TEXT` | `NULL` | Reason and failing rule identifier |
| `last_backup_confirmed_at` | `TIMESTAMPTZ` | `NULL` | Recorded during manual update (`KONFIG-12`) |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Last update timestamp |

#### `settings_versions`
| Column | Type | Constraints | Description |
|---|---|---|---|
| `version` | `INTEGER` | `PK` | Sequential setting version (`KONFIG-08`) |
| `class_a_json` | `JSONB` | `NOT NULL` | Class A settings (`DATA_DICTIONARY §4`) |
| `class_b_json` | `JSONB` | `NOT NULL` | Validated 31 Class B parameters (`DATA_DICTIONARY §3`) |
| `is_valid` | `BOOLEAN` | `NOT NULL DEFAULT TRUE` | Startup validation status (`KONFIG-06`) |
| `changed_by_user_id` | `UUID` | `NULL FK -> users(id)` | NULL for initial `KONFIG-11` baseline |
| `approved_by_user_id` | `UUID` | `NULL FK -> users(id)` | Required when Class B loosened/two-way (`KONFIG-07`) |
| `change_reason` | `TEXT` | `NOT NULL` | Written reason (`KONFIG-07`) |
| `effective_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Server timestamp |

#### `governance_approval_requests`
Unified dual-HR-Admin approval workflow (`KONFIG-07`, `14`, `MASTER-07`, `08`).
- Columns: `id UUID PK`, `request_type TEXT NOT NULL` (`CLASS_B_LOOSENING`, `SITE_COORDINATES`, `SITE_RADIUS_LOOSENING`, `HR_ADMIN_LIFECYCLE`, `AUDITOR_LIFECYCLE`, `DEVELOPER_ACCESS`), `payload_json JSONB NOT NULL`, `proposer_user_id UUID NOT NULL FK -> users(id)`, `propose_reason TEXT NOT NULL`, `status TEXT NOT NULL` (`PENDING`, `APPROVED`, `REJECTED`, `EXPIRED`), `approver_user_id UUID NULL FK -> users(id)`, `decision_reason TEXT NULL`, `expires_at TIMESTAMPTZ NOT NULL`, `decided_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
- **Constraint:** `CHECK (approver_user_id IS NULL OR approver_user_id <> proposer_user_id)`.

#### `developer_access_windows`
- Columns: `id UUID PK`, `governance_request_id UUID NOT NULL FK -> governance_approval_requests(id)`, `requested_by_user_id UUID NOT NULL`, `approved_by_user_id UUID NOT NULL`, `reason TEXT NOT NULL`, `starts_at TIMESTAMPTZ NOT NULL`, `expires_at TIMESTAMPTZ NOT NULL CHECK (expires_at <= starts_at + INTERVAL '7 days')`, `revoked_at TIMESTAMPTZ NULL`, `access_token_hash CHAR(64) NOT NULL UNIQUE`.

---

### 3.2 Identity, Roles, Employees, Sites, and Devices

#### `users`
- `id UUID PK`, `username TEXT UNIQUE NULL`, `full_name TEXT NOT NULL`, `email TEXT NULL`, `password_hash TEXT NULL`, `totp_secret_encrypted TEXT NULL`, `totp_enabled BOOLEAN NOT NULL DEFAULT FALSE`, `status TEXT NOT NULL DEFAULT 'ACTIVE'` (`ACTIVE`, `INACTIVE`), `failed_password_attempts SMALLINT NOT NULL DEFAULT 0`, `failed_totp_attempts SMALLINT NOT NULL DEFAULT 0`, `locked_until TIMESTAMPTZ NULL`, `password_reset_token_hash CHAR(64) NULL`, `password_reset_expires_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
- **Constraint:** Non-employees require `username IS NOT NULL AND password_hash IS NOT NULL`. Auditors require `email IS NOT NULL`.

#### `user_roles`
- `user_id UUID NOT NULL FK -> users(id)`, `role TEXT NOT NULL` (`EMPLOYEE`, `SITE_SUPERVISOR`, `HR_ADMIN`, `AUDITOR`), `assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `PK (user_id, role)`.
- **Trigger Constraint (`§6.1`):** DB `BEFORE INSERT OR UPDATE` trigger rejects: (a) `AUDITOR` combined with any other role, (b) `HR_ADMIN` combined with `SITE_SUPERVISOR` or `EMPLOYEE`, (c) dropping active `HR_ADMIN` count `< 2` or active `AUDITOR` count `< 1` (`MASTER-09`).

#### `totp_recovery_codes`
- `id UUID PK`, `user_id UUID NOT NULL FK -> users(id)`, `code_hash TEXT NOT NULL`, `used_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.

#### `employees`
- `user_id UUID PK FK -> users(id)`, `employee_code TEXT NOT NULL UNIQUE` *(never reused `§7.1`)*, `pin_hash TEXT NULL`, `pin_is_temporary BOOLEAN NOT NULL DEFAULT TRUE`, `pin_expires_at TIMESTAMPTZ NULL`, `must_change_pin BOOLEAN NOT NULL DEFAULT TRUE`, `pin_failed_attempts SMALLINT NOT NULL DEFAULT 0`, `pin_locked_until TIMESTAMPTZ NULL`, `pin_lockouts_24h SMALLINT NOT NULL DEFAULT 0`, `pin_lockout_window_start TIMESTAMPTZ NULL`, `pin_requires_hr_reset BOOLEAN NOT NULL DEFAULT FALSE`, `employee_status TEXT NOT NULL DEFAULT 'PENDING_CONFIRMATION'` (`PENDING_CONFIRMATION`, `ACTIVE`, `INACTIVE`), `permanent_site_id UUID NOT NULL FK -> sites(id)`, `confirmed_by_user_id UUID NULL FK -> users(id)`, `confirmed_at TIMESTAMPTZ NULL`, `confirmation_statement TEXT NULL`, `confirmation_deadline_at TIMESTAMPTZ NOT NULL`, `last_privacy_notice_version INTEGER NULL`, `privacy_accepted_at TIMESTAMPTZ NULL`.

#### `sites`
- `id UUID PK`, `code TEXT NOT NULL UNIQUE`, `name TEXT NOT NULL`, `center_lat DOUBLE PRECISION NOT NULL CHECK (center_lat BETWEEN -90 AND 90)`, `center_lng DOUBLE PRECISION NOT NULL CHECK (center_lng BETWEEN -180 AND 180)`, `radius_m INTEGER NOT NULL DEFAULT 100 CHECK (radius_m BETWEEN 50 AND 300)`, `timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta'`, `status TEXT NOT NULL DEFAULT 'ACTIVE'` (`ACTIVE`, `INACTIVE`), `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.

#### `site_shifts`
- `id UUID PK`, `site_id UUID NOT NULL FK -> sites(id)`, `name TEXT NOT NULL`, `start_time TIME NOT NULL`, `end_time TIME NOT NULL`, `applicable_days SMALLINT[] NOT NULL`, `crosses_midnight BOOLEAN NOT NULL`, `is_active BOOLEAN NOT NULL DEFAULT TRUE`.
- **Invariant (`ANOMALI-03`, `MASTER-07`):** Trigger/service verifies active sites with employees always keep `>= 1` active shift and `work_session_max_hours >= shift_duration + 2h`.

#### `site_supervisors`
- `site_id UUID NOT NULL FK -> sites(id)`, `user_id UUID NOT NULL FK -> users(id)`, `is_active BOOLEAN NOT NULL DEFAULT TRUE`, `assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `assigned_by_user_id UUID NOT NULL FK -> users(id)`, `PK (site_id, user_id)`.

#### `site_assignments`
- `id UUID PK`, `employee_user_id UUID NOT NULL FK -> employees(user_id)`, `assignment_type TEXT NOT NULL` (`PERMANENT`, `TEMPORARY`), `target_site_id UUID NOT NULL FK -> sites(id)`, `effective_date DATE NOT NULL`, `end_date DATE NULL`, `reason TEXT NOT NULL`, `created_by_user_id UUID NOT NULL FK -> users(id)`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
- **Constraint (`MASTER-03`):** `TEMPORARY` requires `end_date IS NOT NULL AND end_date >= effective_date`; overlap check enforced inside transaction lock + exclusion index on `(employee_user_id, daterange(effective_date, end_date, '[]')) WHERE assignment_type = 'TEMPORARY'`.

#### `registered_devices`
- `id UUID PK`, `employee_user_id UUID NOT NULL FK -> employees(user_id)`, `token_hash CHAR(64) NOT NULL UNIQUE`, `browser_name TEXT NOT NULL`, `os_name TEXT NOT NULL`, `device_model_hint TEXT NULL`, `first_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `status TEXT NOT NULL DEFAULT 'ACTIVE'` (`ACTIVE`, `REVOKED`), `approved_by_user_id UUID NULL FK -> users(id)`, `approved_at TIMESTAMPTZ NULL`, `revoked_by_user_id UUID NULL FK -> users(id)`, `revoked_at TIMESTAMPTZ NULL`, `revocation_reason TEXT NULL`.

#### `device_registration_requests`
- `id UUID PK`, `employee_user_id UUID NOT NULL FK -> employees(user_id)`, `pending_cookie_hash CHAR(64) NOT NULL`, `browser_name TEXT NOT NULL`, `os_name TEXT NOT NULL`, `device_model_hint TEXT NULL`, `status TEXT NOT NULL DEFAULT 'PENDING'` (`PENDING`, `APPROVED`, `REJECTED`), `approver_user_id UUID NULL FK -> users(id)`, `revoked_device_id UUID NULL FK -> registered_devices(id)`, `decision_reason TEXT NULL`, `decided_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
- **Partial Unique Index:** `UNIQUE (employee_user_id, pending_cookie_hash) WHERE status = 'PENDING'` (prevents duplicate request spam).

#### `sessions` & `auth_rate_limits`
- `sessions`: `id UUID PK`, `token_hash CHAR(64) NOT NULL UNIQUE`, `user_id UUID NOT NULL FK -> users(id)`, `auth_context TEXT NOT NULL`, `device_id UUID NULL FK -> registered_devices(id)`, `expires_at TIMESTAMPTZ NOT NULL`, `last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `revoked_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
- `auth_rate_limits`: `bucket_key TEXT PK` (`DEV:<hash>` or `IP:<ip>`), `failed_count INTEGER NOT NULL`, `window_started_at TIMESTAMPTZ NOT NULL`, `blocked_until TIMESTAMPTZ NULL`.

#### `attendance_tokens` (`ABSEN-07`)
- `id UUID PK`, `token_hash CHAR(64) NOT NULL UNIQUE`, `employee_user_id UUID NOT NULL FK -> employees(user_id)`, `device_id UUID NOT NULL FK -> registered_devices(id)`, `intended_type TEXT NOT NULL` (`CHECK_IN`, `CHECK_OUT`), `target_session_checkin_event_id UUID NULL`, `site_id UUID NOT NULL FK -> sites(id)`, `settings_version INTEGER NOT NULL FK -> settings_versions(version)`, `stage1_lat DOUBLE PRECISION NOT NULL`, `stage1_lng DOUBLE PRECISION NOT NULL`, `stage1_accuracy_m DOUBLE PRECISION NOT NULL`, `stage1_distance_m DOUBLE PRECISION NOT NULL`, `issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `expires_at TIMESTAMPTZ NOT NULL`, `consumed_at TIMESTAMPTZ NULL`, `status TEXT NOT NULL DEFAULT 'ISSUED'` (`ISSUED`, `CONSUMED`, `FAILED`, `EXPIRED`).

---

### 3.3 Append-Only Chains, Snapshots, Photos, and Integrity Tables

#### `chain_heads` & `chain_segment_anchors`
- `chain_heads`: `chain_name TEXT PK` (`ATTENDANCE_EVENTS`, `AUDIT_LOGS`), `last_seq BIGINT NOT NULL DEFAULT 0`, `last_hash CHAR(64) NOT NULL`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
- `chain_segment_anchors`: `id UUID PK`, `chain_name TEXT NOT NULL`, `segment_year SMALLINT NOT NULL`, `start_seq BIGINT NOT NULL`, `end_seq BIGINT NOT NULL`, `start_prev_hash CHAR(64) NOT NULL`, `closing_hash CHAR(64) NOT NULL`, `row_count BIGINT NOT NULL`, `pruned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `pruned_by_job TEXT NOT NULL`, `UNIQUE (chain_name, segment_year)`.

#### `attendance_events` (**APPEND-ONLY**, `INTEGRITAS-01`, `02`, `03`, `06`)
| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `UUID` | `PK` | Public event reference (`ABSEN-05`) |
| `seq` | `BIGINT` | `NOT NULL UNIQUE` | Gapless monotonic chain sequence |
| `event_type` | `TEXT` | `NOT NULL CHECK (...)` | `CHECK_IN`, `CHECK_OUT`, `CORRECTION`, `MAKEUP` |
| `employee_user_id` | `UUID` | `NOT NULL FK -> employees(user_id)` | Subject employee |
| `snapshot_employee_code` | `TEXT` | `NOT NULL` | Copied at event creation (`INTEGRITAS-02`) |
| `snapshot_employee_name` | `TEXT` | `NOT NULL` | Copied at event creation |
| `site_id` | `UUID` | `NOT NULL FK -> sites(id)` | Event site |
| `snapshot_site_code` | `TEXT` | `NOT NULL` | Copied at event creation |
| `snapshot_site_name` | `TEXT` | `NOT NULL` | Copied at event creation |
| `snapshot_site_timezone` | `TEXT` | `NOT NULL` | Copied at event creation (`ABSEN-06`) |
| `server_timestamp` | `TIMESTAMPTZ` | `NOT NULL` | Authoritative Stage 2 / Susulan time |
| `session_date` | `DATE` | `NOT NULL` | `Tanggal Sesi` in `snapshot_site_timezone` |
| `paired_checkin_event_id` | `UUID` | `NULL FK -> attendance_events(id)` | Required for `CHECK_OUT` (`VALID-03`) & `CORRECTION` |
| `corrected_target_event_id` | `UUID` | `NULL FK -> attendance_events(id)` | Original event or session anchor (`KOREKSI-05`) |
| `source_audit_log_id` | `UUID` | `NULL UNIQUE FK -> audit_logs(id)` | Required & unique for `MAKEUP` (`KOREKSI-09b`) |
| `effective_checkin_at` | `TIMESTAMPTZ` | `NULL` | Populated on `CHECK_IN`, check-in `MAKEUP`, and `CORRECTION` (carries full resulting check-in timestamp on `CORRECTION`) |
| `effective_checkout_at` | `TIMESTAMPTZ` | `NULL` | Populated on `CHECK_OUT`, check-out `MAKEUP`, and `CORRECTION` (carries full resulting check-out timestamp on `CORRECTION`) |
| `latitude` | `DOUBLE PRECISION` | `NULL` | Required for `CHECK_IN`/`CHECK_OUT`; nullable on `MAKEUP` from GPS-denial (`GAP-18`) |
| `longitude` | `DOUBLE PRECISION` | `NULL` | Same as above |
| `gps_accuracy_m` | `DOUBLE PRECISION` | `NULL` | Same as above |
| `distance_m` | `DOUBLE PRECISION` | `NULL` | Same as above |
| `device_id` | `UUID` | `NULL FK -> registered_devices(id)` | Required for normal attendance |
| `photo_hash` | `CHAR(64)` | `NULL` | Required for `CHECK_IN`/`CHECK_OUT` (`FOTO-04`); `NULL` for `MAKEUP`/`CORRECTION` (`KOREKSI-09f`) |
| `settings_version` | `INTEGER` | `NOT NULL FK -> settings_versions(version)` | Active settings version (`KONFIG-08`) |
| `request_id` | `UUID` | `NULL` | Linked approved `attendance_requests(id)` |
| `approved_by_user_id` | `UUID` | `NULL FK -> users(id)` | Required for `CORRECTION` / `MAKEUP` |
| `approved_at` | `TIMESTAMPTZ` | `NULL` | Approval timestamp |
| `prev_hash` | `CHAR(64)` | `NOT NULL` | Previous `event_hash` or genesis/anchor |
| `event_hash` | `CHAR(64)` | `NOT NULL UNIQUE` | Canonical SHA-256 hash |

- **Critical DB Constraints on `attendance_events`:**
  - `CHECK` constraint enforcing `photo_hash IS NOT NULL AND latitude IS NOT NULL AND longitude IS NOT NULL AND gps_accuracy_m IS NOT NULL AND distance_m IS NOT NULL AND device_id IS NOT NULL` whenever `event_type IN ('CHECK_IN', 'CHECK_OUT')`.
  - Partial unique index `uniq_session_per_employee_date` on `(employee_user_id, session_date)` `WHERE (event_type = 'CHECK_IN' OR (event_type = 'MAKEUP' AND effective_checkin_at IS NOT NULL))` — enforces **one session per `Tanggal Sesi` at the database level (`VALID-02`)**!
  - Partial unique index `uniq_checkout_per_checkin` on `(paired_checkin_event_id)` `WHERE (event_type = 'CHECK_OUT' OR (event_type = 'MAKEUP' AND paired_checkin_event_id IS NOT NULL))` — enforces **at most one check-out per check-in (`VALID-03`)**!
  - Indexes: `(employee_user_id, session_date DESC)`, `(site_id, session_date DESC)`, `(photo_hash) WHERE photo_hash IS NOT NULL` (fast `ANOMALI-07` check).

#### `attendance_photos` (`§7.6`, `FOTO-04`, `06`)
- `id UUID PK`, `attendance_event_id UUID NOT NULL UNIQUE FK -> attendance_events(id)`, `photo_hash CHAR(64) NOT NULL`, `storage_key TEXT NOT NULL`, `wrapped_dek TEXT NOT NULL`, `iv_hex CHAR(24) NOT NULL`, `auth_tag_hex CHAR(32) NOT NULL`, `mime_type TEXT NOT NULL`, `byte_size INTEGER NOT NULL`, `status TEXT NOT NULL DEFAULT 'STORED'` (`STORED`, `RETENTION_DELETED`), `retention_until TIMESTAMPTZ NOT NULL`, `deleted_at TIMESTAMPTZ NULL`, `deleted_by_job TEXT NULL`.

#### `audit_logs` (**APPEND-ONLY**, `§7.9`, `AUDIT-01`–`08`)
- `id UUID PK`, `seq BIGINT NOT NULL UNIQUE`, `server_timestamp TIMESTAMPTZ NOT NULL`, `actor_user_id UUID NULL FK -> users(id)`, `actor_role_snapshot TEXT NULL`, `device_id UUID NULL`, `client_instance_id TEXT NULL`, `ip_address INET NULL`, `action_type TEXT NOT NULL`, `target_entity_type TEXT NULL`, `target_entity_id TEXT NULL`, `site_id UUID NULL`, `intended_attendance_type TEXT NULL`, `latitude DOUBLE PRECISION NULL`, `longitude DOUBLE PRECISION NULL`, `gps_accuracy_m DOUBLE PRECISION NULL`, `distance_m DOUBLE PRECISION NULL`, `outcome TEXT NOT NULL` (`SUCCESS`, `FAILED`, `REJECTED`), `reason_code TEXT NULL`, `before_value JSONB NULL`, `after_value JSONB NULL`, `written_reason TEXT NULL`, `prev_hash CHAR(64) NOT NULL`, `entry_hash CHAR(64) NOT NULL UNIQUE`.
- Indexes: `(server_timestamp DESC)`, `(actor_user_id, server_timestamp DESC)`, `(site_id, server_timestamp DESC)`, `(outcome, reason_code)`.

---

### 3.4 Requests, Anomalies, Photo Samples, Reporting, and Operational Tables

- **`attendance_requests` (`§7.7`, `KOREKSI-*`):** `id UUID PK`, `request_type TEXT NOT NULL`, `employee_user_id UUID NOT NULL FK -> employees(user_id)`, `submitter_user_id UUID NOT NULL FK -> users(id)`, `site_id UUID NOT NULL FK -> sites(id)`, `session_checkin_event_id UUID NULL FK -> attendance_events(id)`, `source_audit_log_id UUID NULL UNIQUE FK -> audit_logs(id)`, `proposed_checkin_at TIMESTAMPTZ NULL`, `proposed_checkout_at TIMESTAMPTZ NULL`, `submit_reason TEXT NOT NULL CHECK (char_length(submit_reason) >= 20)`, `assigned_approver_role TEXT NOT NULL`, `escalated_to_hr_at TIMESTAMPTZ NULL`, `status TEXT NOT NULL DEFAULT 'PENDING'`, `approver_user_id UUID NULL FK -> users(id)`, `decision_reason TEXT NULL`, `approver_statement TEXT NULL`, `verification_source TEXT NULL`, `decided_at TIMESTAMPTZ NULL`, `is_locked_period_adjustment BOOLEAN NOT NULL DEFAULT FALSE`, `reporting_period_id UUID NULL FK -> reporting_periods(id)`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
  - Partial Unique Index (`GAP-14`): `UNIQUE (session_checkin_event_id) WHERE (request_type = 'CORRECTION' AND status = 'PENDING')`.
  - Separation Constraint: `CHECK (approver_user_id IS NULL OR (approver_user_id <> submitter_user_id AND approver_user_id <> employee_user_id))`.
- **`reporting_periods` (`§7.12`):** `id UUID PK`, `year_month CHAR(7) NOT NULL UNIQUE`, `status TEXT NOT NULL DEFAULT 'OPEN'` (`OPEN`, `LOCKED`), `locked_by_user_id UUID NULL FK -> users(id)`, `locked_at TIMESTAMPTZ NULL`.
- **`photo_sample_batches` & `photo_sample_reviews` (`FOTO-07`):** Tracks weekly 5% (min 5) per-site random sample selections and Supervisor reviews (`PENDING`, `MATCH`, `MISMATCH`, `reviewed_by_user_id <> subject_user_id`).
- **`anomaly_flags` (`ANOMALI-01..10`):** `id UUID PK`, `anomaly_type TEXT NOT NULL`, `employee_user_id UUID NULL FK -> employees(user_id)`, `site_id UUID NOT NULL FK -> sites(id)`, `attendance_event_id UUID NULL`, `session_checkin_event_id UUID NULL`, `related_user_id UUID NULL`, `dedupe_key TEXT NOT NULL UNIQUE` *(prevents daily duplicate alerts for ongoing streaks like `ANOMALI-08`)*, `details_json JSONB NOT NULL`, `review_status TEXT NOT NULL DEFAULT 'OPEN'`, `reviewer_user_id UUID NULL`, `review_notes TEXT NULL`, `reviewed_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
  - Constraint: `CHECK (reviewer_user_id IS NULL OR (reviewer_user_id <> employee_user_id AND (related_user_id IS NULL OR reviewer_user_id <> related_user_id)))`.
- **`integrity_checkpoints` & `integrity_verification_runs` & `compliance_check_runs` & `weekly_master_reports`:** Persist daily `00:05` checkpoint metadata & delivery flags, Auditor verification outcomes + backup restore incident records (`INTEGRITAS-09`), `KONFIG-10` self-check results, and `MASTER-06` weekly report acknowledgments.
- **`in_app_notifications` & `email_outbox`:** Persistent per-user notifications (`NOTIF-01`) and retryable SMTP outbox (`NOTIF-02`).

---

## 4. Transaction Boundaries & Concurrency Protocol (`VALID-06`, `DB-001`, `DB-002`)

```sql
-- Canonical Stage 2 Commit Transaction Outline (executed AFTER Sharp + AES-GCM photo write)
BEGIN;
  SELECT * FROM employees WHERE user_id = $1 FOR UPDATE;          -- 1. Serialize per-employee attendance
  SELECT * FROM attendance_tokens WHERE token_hash = $2 FOR UPDATE; -- 2. Single-use token check
  -- Re-check VALID-01..04, site, LOKASI-03, mark token CONSUMED, revoke employee session
  SELECT last_seq, last_hash FROM chain_heads WHERE chain_name = 'ATTENDANCE_EVENTS' FOR UPDATE; -- 3a
  SELECT last_seq, last_hash FROM chain_heads WHERE chain_name = 'AUDIT_LOGS' FOR UPDATE;        -- 3b
  INSERT INTO attendance_events (...);
  INSERT INTO attendance_photos (...);
  INSERT INTO audit_logs (...);
  UPDATE chain_heads SET last_seq = ..., last_hash = ... WHERE chain_name = 'ATTENDANCE_EVENTS';
  UPDATE chain_heads SET last_seq = ..., last_hash = ... WHERE chain_name = 'AUDIT_LOGS';
COMMIT;
```

Always locking `ATTENDANCE_EVENTS` before `AUDIT_LOGS` guarantees zero circular lock deadlocks across all concurrent endpoints.
