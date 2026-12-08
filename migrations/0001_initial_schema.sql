CREATE EXTENSION IF NOT EXISTS btree_gist;

DO $$
DECLARE
  installed_rules_level_too_high BOOLEAN;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'migrator_role')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'retention_maintainer') THEN
    RAISE EXCEPTION 'Database roles must be provisioned before applying migrations';
  END IF;

  IF to_regclass('public.system_installation') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.system_installation WHERE locked_rules_level > 1)'
      INTO installed_rules_level_too_high;
    IF installed_rules_level_too_high THEN
      RAISE EXCEPTION 'Migration rejected: binary locked rules level is below the installed level';
    END IF;
  END IF;
END
$$;

CREATE TABLE public.system_installation (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  company_name TEXT NOT NULL CHECK (char_length(btrim(company_name)) > 0),
  locked_rules_level INTEGER NOT NULL CHECK (locked_rules_level >= 1),
  core_version TEXT NOT NULL,
  core_checksum CHAR(64) NOT NULL CHECK (core_checksum ~ '^[0-9a-f]{64}$'),
  setup_completed_at TIMESTAMPTZ,
  setup_token_hash CHAR(64) CHECK (setup_token_hash IS NULL OR setup_token_hash ~ '^[0-9a-f]{64}$'),
  safe_mode_active BOOLEAN NOT NULL DEFAULT FALSE,
  safe_mode_reason TEXT,
  last_backup_confirmed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (setup_completed_at IS NULL OR setup_token_hash IS NULL)
);

CREATE TABLE public.users (
  id UUID PRIMARY KEY,
  username TEXT UNIQUE,
  full_name TEXT NOT NULL CHECK (char_length(btrim(full_name)) > 0),
  email TEXT,
  password_hash TEXT,
  totp_secret_encrypted TEXT,
  totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  failed_password_attempts SMALLINT NOT NULL DEFAULT 0 CHECK (failed_password_attempts >= 0),
  failed_totp_attempts SMALLINT NOT NULL DEFAULT 0 CHECK (failed_totp_attempts >= 0),
  locked_until TIMESTAMPTZ,
  password_reset_token_hash CHAR(64) CHECK (password_reset_token_hash IS NULL OR password_reset_token_hash ~ '^[0-9a-f]{64}$'),
  password_reset_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((password_reset_token_hash IS NULL) = (password_reset_expires_at IS NULL))
);

CREATE TABLE public.sites (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL UNIQUE CHECK (char_length(btrim(code)) > 0),
  name TEXT NOT NULL CHECK (char_length(btrim(name)) > 0),
  center_lat DOUBLE PRECISION NOT NULL CHECK (center_lat BETWEEN -90 AND 90),
  center_lng DOUBLE PRECISION NOT NULL CHECK (center_lng BETWEEN -180 AND 180),
  radius_m INTEGER NOT NULL DEFAULT 100 CHECK (radius_m BETWEEN 50 AND 300),
  timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta' CHECK (char_length(btrim(timezone)) > 0),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.user_roles (
  user_id UUID NOT NULL REFERENCES public.users(id),
  role TEXT NOT NULL CHECK (role IN ('EMPLOYEE', 'SITE_SUPERVISOR', 'HR_ADMIN', 'AUDITOR')),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, role)
);

CREATE TABLE public.settings_versions (
  version INTEGER PRIMARY KEY CHECK (version >= 1),
  class_a_json JSONB NOT NULL CHECK (jsonb_typeof(class_a_json) = 'object'),
  class_b_json JSONB NOT NULL CHECK (jsonb_typeof(class_b_json) = 'object'),
  is_valid BOOLEAN NOT NULL DEFAULT TRUE,
  changed_by_user_id UUID REFERENCES public.users(id),
  approved_by_user_id UUID REFERENCES public.users(id),
  change_reason TEXT NOT NULL CHECK (char_length(btrim(change_reason)) > 0),
  effective_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (approved_by_user_id IS NULL OR approved_by_user_id <> changed_by_user_id)
);

CREATE TABLE public.governance_approval_requests (
  id UUID PRIMARY KEY,
  request_type TEXT NOT NULL CHECK (request_type IN (
    'CLASS_B_LOOSENING', 'SITE_COORDINATES', 'SITE_RADIUS_LOOSENING',
    'HR_ADMIN_LIFECYCLE', 'AUDITOR_LIFECYCLE', 'DEVELOPER_ACCESS'
  )),
  payload_json JSONB NOT NULL CHECK (jsonb_typeof(payload_json) = 'object'),
  proposer_user_id UUID NOT NULL REFERENCES public.users(id),
  propose_reason TEXT NOT NULL CHECK (char_length(btrim(propose_reason)) > 0),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED')),
  approver_user_id UUID REFERENCES public.users(id),
  decision_reason TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (approver_user_id IS NULL OR approver_user_id <> proposer_user_id),
  CHECK ((status = 'PENDING' AND decided_at IS NULL) OR (status <> 'PENDING' AND decided_at IS NOT NULL))
);

CREATE TABLE public.developer_access_windows (
  id UUID PRIMARY KEY,
  governance_request_id UUID NOT NULL REFERENCES public.governance_approval_requests(id),
  requested_by_user_id UUID NOT NULL REFERENCES public.users(id),
  approved_by_user_id UUID NOT NULL REFERENCES public.users(id),
  reason TEXT NOT NULL CHECK (char_length(btrim(reason)) > 0),
  starts_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  access_token_hash CHAR(64) NOT NULL UNIQUE CHECK (access_token_hash ~ '^[0-9a-f]{64}$'),
  CHECK (approved_by_user_id <> requested_by_user_id),
  CHECK (expires_at > starts_at AND expires_at <= starts_at + INTERVAL '7 days'),
  CHECK (revoked_at IS NULL OR revoked_at >= starts_at)
);

CREATE TABLE public.totp_recovery_codes (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.users(id),
  code_hash TEXT NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.employees (
  user_id UUID PRIMARY KEY REFERENCES public.users(id),
  employee_code TEXT NOT NULL UNIQUE CHECK (char_length(btrim(employee_code)) > 0),
  pin_hash TEXT,
  pin_is_temporary BOOLEAN NOT NULL DEFAULT TRUE,
  pin_expires_at TIMESTAMPTZ,
  must_change_pin BOOLEAN NOT NULL DEFAULT TRUE,
  pin_failed_attempts SMALLINT NOT NULL DEFAULT 0 CHECK (pin_failed_attempts >= 0),
  pin_locked_until TIMESTAMPTZ,
  pin_lockouts_24h SMALLINT NOT NULL DEFAULT 0 CHECK (pin_lockouts_24h >= 0),
  pin_lockout_window_start TIMESTAMPTZ,
  pin_requires_hr_reset BOOLEAN NOT NULL DEFAULT FALSE,
  employee_status TEXT NOT NULL DEFAULT 'PENDING_CONFIRMATION'
    CHECK (employee_status IN ('PENDING_CONFIRMATION', 'ACTIVE', 'INACTIVE')),
  permanent_site_id UUID NOT NULL REFERENCES public.sites(id),
  confirmed_by_user_id UUID REFERENCES public.users(id),
  confirmed_at TIMESTAMPTZ,
  confirmation_statement TEXT,
  confirmation_deadline_at TIMESTAMPTZ NOT NULL,
  last_privacy_notice_version INTEGER CHECK (last_privacy_notice_version IS NULL OR last_privacy_notice_version >= 1),
  privacy_accepted_at TIMESTAMPTZ,
  CHECK ((confirmed_by_user_id IS NULL) = (confirmed_at IS NULL)),
  CHECK ((last_privacy_notice_version IS NULL) = (privacy_accepted_at IS NULL))
);

CREATE TABLE public.site_shifts (
  id UUID PRIMARY KEY,
  site_id UUID NOT NULL REFERENCES public.sites(id),
  name TEXT NOT NULL CHECK (char_length(btrim(name)) > 0),
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  applicable_days SMALLINT[] NOT NULL,
  crosses_midnight BOOLEAN NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  CHECK (start_time <> end_time),
  CHECK ((crosses_midnight AND end_time < start_time) OR (NOT crosses_midnight AND end_time > start_time)),
  CHECK (
    cardinality(applicable_days) > 0
    AND applicable_days <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::SMALLINT[]
    AND array_position(applicable_days, NULL) IS NULL
  )
);

CREATE TABLE public.site_supervisors (
  site_id UUID NOT NULL REFERENCES public.sites(id),
  user_id UUID NOT NULL REFERENCES public.users(id),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  assigned_by_user_id UUID NOT NULL REFERENCES public.users(id),
  PRIMARY KEY (site_id, user_id)
);

CREATE TABLE public.site_assignments (
  id UUID PRIMARY KEY,
  employee_user_id UUID NOT NULL REFERENCES public.employees(user_id),
  assignment_type TEXT NOT NULL CHECK (assignment_type IN ('PERMANENT', 'TEMPORARY')),
  target_site_id UUID NOT NULL REFERENCES public.sites(id),
  effective_date DATE NOT NULL,
  end_date DATE,
  reason TEXT NOT NULL CHECK (char_length(btrim(reason)) > 0),
  created_by_user_id UUID NOT NULL REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (assignment_type = 'PERMANENT' AND end_date IS NULL)
    OR (assignment_type = 'TEMPORARY' AND end_date IS NOT NULL AND end_date >= effective_date)
  ),
  EXCLUDE USING gist (
    employee_user_id WITH =,
    daterange(effective_date, end_date, '[]') WITH &&
  ) WHERE (assignment_type = 'TEMPORARY')
);

CREATE TABLE public.registered_devices (
  id UUID PRIMARY KEY,
  employee_user_id UUID NOT NULL REFERENCES public.employees(user_id),
  token_hash CHAR(64) NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  browser_name TEXT NOT NULL,
  os_name TEXT NOT NULL,
  device_model_hint TEXT,
  first_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED')),
  approved_by_user_id UUID REFERENCES public.users(id),
  approved_at TIMESTAMPTZ,
  revoked_by_user_id UUID REFERENCES public.users(id),
  revoked_at TIMESTAMPTZ,
  revocation_reason TEXT,
  CHECK (last_used_at >= first_used_at),
  CHECK ((approved_by_user_id IS NULL) = (approved_at IS NULL)),
  CHECK ((revoked_by_user_id IS NULL) = (revoked_at IS NULL))
);

CREATE TABLE public.device_registration_requests (
  id UUID PRIMARY KEY,
  employee_user_id UUID NOT NULL REFERENCES public.employees(user_id),
  pending_cookie_hash CHAR(64) NOT NULL CHECK (pending_cookie_hash ~ '^[0-9a-f]{64}$'),
  browser_name TEXT NOT NULL,
  os_name TEXT NOT NULL,
  device_model_hint TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  approver_user_id UUID REFERENCES public.users(id),
  revoked_device_id UUID REFERENCES public.registered_devices(id),
  decision_reason TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((status = 'PENDING' AND decided_at IS NULL) OR (status <> 'PENDING' AND decided_at IS NOT NULL))
);

CREATE TABLE public.sessions (
  id UUID PRIMARY KEY,
  token_hash CHAR(64) NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_id UUID NOT NULL REFERENCES public.users(id),
  auth_context TEXT NOT NULL CHECK (auth_context IN (
    'EMPLOYEE_ATTENDANCE', 'EMPLOYEE_PORTAL', 'STAFF_PORTAL', 'PIN_CHANGE_ONLY'
  )),
  device_id UUID REFERENCES public.registered_devices(id),
  expires_at TIMESTAMPTZ NOT NULL,
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (expires_at > created_at),
  CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);

CREATE TABLE public.auth_rate_limits (
  bucket_key TEXT PRIMARY KEY CHECK (bucket_key LIKE 'DEV:%' OR bucket_key LIKE 'IP:%'),
  failed_count INTEGER NOT NULL CHECK (failed_count >= 0),
  window_started_at TIMESTAMPTZ NOT NULL,
  blocked_until TIMESTAMPTZ
);

CREATE TABLE public.reporting_periods (
  id UUID PRIMARY KEY,
  year_month CHAR(7) NOT NULL UNIQUE
    CHECK (year_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'LOCKED')),
  locked_by_user_id UUID REFERENCES public.users(id),
  locked_at TIMESTAMPTZ,
  CHECK ((status = 'OPEN' AND locked_by_user_id IS NULL AND locked_at IS NULL)
    OR (status = 'LOCKED' AND locked_by_user_id IS NOT NULL AND locked_at IS NOT NULL))
);

CREATE TABLE public.attendance_tokens (
  id UUID PRIMARY KEY,
  token_hash CHAR(64) NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  employee_user_id UUID NOT NULL REFERENCES public.employees(user_id),
  device_id UUID NOT NULL REFERENCES public.registered_devices(id),
  intended_type TEXT NOT NULL CHECK (intended_type IN ('CHECK_IN', 'CHECK_OUT')),
  target_session_checkin_event_id UUID,
  site_id UUID NOT NULL REFERENCES public.sites(id),
  settings_version INTEGER NOT NULL REFERENCES public.settings_versions(version),
  stage1_lat DOUBLE PRECISION NOT NULL CHECK (stage1_lat BETWEEN -90 AND 90),
  stage1_lng DOUBLE PRECISION NOT NULL CHECK (stage1_lng BETWEEN -180 AND 180),
  stage1_accuracy_m DOUBLE PRECISION NOT NULL CHECK (stage1_accuracy_m >= 0),
  stage1_distance_m DOUBLE PRECISION NOT NULL CHECK (stage1_distance_m >= 0),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'ISSUED' CHECK (status IN ('ISSUED', 'CONSUMED', 'FAILED', 'EXPIRED')),
  CHECK (expires_at > issued_at),
  CHECK ((status = 'CONSUMED') = (consumed_at IS NOT NULL))
);

CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY,
  seq BIGINT NOT NULL UNIQUE CHECK (seq >= 1),
  server_timestamp TIMESTAMPTZ NOT NULL,
  actor_user_id UUID REFERENCES public.users(id),
  actor_role_snapshot TEXT,
  device_id UUID REFERENCES public.registered_devices(id),
  client_instance_id TEXT,
  ip_address INET,
  action_type TEXT NOT NULL CHECK (char_length(btrim(action_type)) > 0),
  target_entity_type TEXT,
  target_entity_id TEXT,
  site_id UUID REFERENCES public.sites(id),
  intended_attendance_type TEXT CHECK (intended_attendance_type IS NULL OR intended_attendance_type IN ('CHECK_IN', 'CHECK_OUT')),
  latitude DOUBLE PRECISION CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  gps_accuracy_m DOUBLE PRECISION CHECK (gps_accuracy_m IS NULL OR gps_accuracy_m >= 0),
  distance_m DOUBLE PRECISION CHECK (distance_m IS NULL OR distance_m >= 0),
  outcome TEXT NOT NULL CHECK (outcome IN ('SUCCESS', 'FAILED', 'REJECTED')),
  reason_code TEXT,
  before_value JSONB,
  after_value JSONB,
  written_reason TEXT,
  prev_hash CHAR(64) NOT NULL CHECK (prev_hash ~ '^[0-9a-f]{64}$'),
  entry_hash CHAR(64) NOT NULL UNIQUE CHECK (entry_hash ~ '^[0-9a-f]{64}$')
);

CREATE TABLE public.attendance_events (
  id UUID PRIMARY KEY,
  seq BIGINT NOT NULL UNIQUE CHECK (seq >= 1),
  event_type TEXT NOT NULL CHECK (event_type IN ('CHECK_IN', 'CHECK_OUT', 'CORRECTION', 'MAKEUP')),
  employee_user_id UUID NOT NULL REFERENCES public.employees(user_id),
  snapshot_employee_code TEXT NOT NULL,
  snapshot_employee_name TEXT NOT NULL,
  site_id UUID NOT NULL REFERENCES public.sites(id),
  snapshot_site_code TEXT NOT NULL,
  snapshot_site_name TEXT NOT NULL,
  snapshot_site_timezone TEXT NOT NULL,
  server_timestamp TIMESTAMPTZ NOT NULL,
  session_date DATE NOT NULL,
  paired_checkin_event_id UUID REFERENCES public.attendance_events(id),
  corrected_target_event_id UUID REFERENCES public.attendance_events(id),
  source_audit_log_id UUID UNIQUE REFERENCES public.audit_logs(id),
  effective_checkin_at TIMESTAMPTZ,
  effective_checkout_at TIMESTAMPTZ,
  latitude DOUBLE PRECISION CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  gps_accuracy_m DOUBLE PRECISION CHECK (gps_accuracy_m IS NULL OR gps_accuracy_m >= 0),
  distance_m DOUBLE PRECISION CHECK (distance_m IS NULL OR distance_m >= 0),
  device_id UUID REFERENCES public.registered_devices(id),
  photo_hash CHAR(64) CHECK (photo_hash IS NULL OR photo_hash ~ '^[0-9a-f]{64}$'),
  settings_version INTEGER NOT NULL REFERENCES public.settings_versions(version),
  request_id UUID,
  approved_by_user_id UUID REFERENCES public.users(id),
  approved_at TIMESTAMPTZ,
  prev_hash CHAR(64) NOT NULL CHECK (prev_hash ~ '^[0-9a-f]{64}$'),
  event_hash CHAR(64) NOT NULL UNIQUE CHECK (event_hash ~ '^[0-9a-f]{64}$'),
  CHECK (
    event_type NOT IN ('CHECK_IN', 'CHECK_OUT')
    OR (photo_hash IS NOT NULL AND latitude IS NOT NULL AND longitude IS NOT NULL
      AND gps_accuracy_m IS NOT NULL AND distance_m IS NOT NULL AND device_id IS NOT NULL)
  ),
  CHECK (event_type <> 'CHECK_OUT' OR paired_checkin_event_id IS NOT NULL),
  CHECK (event_type <> 'CHECK_IN' OR effective_checkin_at IS NOT NULL),
  CHECK (event_type <> 'CHECK_OUT' OR effective_checkout_at IS NOT NULL),
  CHECK (event_type <> 'CORRECTION' OR (paired_checkin_event_id IS NOT NULL AND approved_by_user_id IS NOT NULL AND approved_at IS NOT NULL)),
  CHECK (event_type <> 'MAKEUP' OR (source_audit_log_id IS NOT NULL AND approved_by_user_id IS NOT NULL AND approved_at IS NOT NULL)),
  CHECK (event_type NOT IN ('CORRECTION', 'MAKEUP') OR request_id IS NOT NULL),
  CHECK (event_type NOT IN ('MAKEUP', 'CORRECTION') OR photo_hash IS NULL),
  CHECK (approved_by_user_id IS NULL OR approved_at IS NOT NULL)
);

CREATE TABLE public.attendance_photos (
  id UUID PRIMARY KEY,
  attendance_event_id UUID NOT NULL UNIQUE REFERENCES public.attendance_events(id),
  photo_hash CHAR(64) NOT NULL CHECK (photo_hash ~ '^[0-9a-f]{64}$'),
  storage_key TEXT NOT NULL UNIQUE,
  wrapped_dek TEXT NOT NULL,
  iv_hex CHAR(24) NOT NULL CHECK (iv_hex ~ '^[0-9a-f]{24}$'),
  auth_tag_hex CHAR(32) NOT NULL CHECK (auth_tag_hex ~ '^[0-9a-f]{32}$'),
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  byte_size INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 2097152),
  status TEXT NOT NULL DEFAULT 'STORED' CHECK (status IN ('STORED', 'RETENTION_DELETED')),
  retention_until TIMESTAMPTZ NOT NULL,
  deleted_at TIMESTAMPTZ,
  deleted_by_job TEXT,
  CHECK ((status = 'STORED' AND deleted_at IS NULL AND deleted_by_job IS NULL)
    OR (status = 'RETENTION_DELETED' AND deleted_at IS NOT NULL AND deleted_by_job IS NOT NULL))
);

CREATE TABLE public.attendance_requests (
  id UUID PRIMARY KEY,
  request_type TEXT NOT NULL CHECK (request_type IN ('CORRECTION', 'MAKEUP')),
  employee_user_id UUID NOT NULL REFERENCES public.employees(user_id),
  submitter_user_id UUID NOT NULL REFERENCES public.users(id),
  site_id UUID NOT NULL REFERENCES public.sites(id),
  session_checkin_event_id UUID REFERENCES public.attendance_events(id),
  source_audit_log_id UUID UNIQUE REFERENCES public.audit_logs(id),
  proposed_checkin_at TIMESTAMPTZ,
  proposed_checkout_at TIMESTAMPTZ,
  submit_reason TEXT NOT NULL CHECK (char_length(btrim(submit_reason)) >= 20),
  assigned_approver_role TEXT NOT NULL CHECK (assigned_approver_role IN ('SITE_SUPERVISOR', 'HR_ADMIN')),
  escalated_to_hr_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELED')),
  approver_user_id UUID REFERENCES public.users(id),
  decision_reason TEXT,
  approver_statement TEXT,
  verification_source TEXT,
  decided_at TIMESTAMPTZ,
  is_locked_period_adjustment BOOLEAN NOT NULL DEFAULT FALSE,
  reporting_period_id UUID REFERENCES public.reporting_periods(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (approver_user_id IS NULL OR (approver_user_id <> submitter_user_id AND approver_user_id <> employee_user_id)),
  CHECK (
    (status = 'PENDING' AND decided_at IS NULL AND approver_user_id IS NULL)
    OR (status IN ('APPROVED', 'REJECTED') AND decided_at IS NOT NULL AND approver_user_id IS NOT NULL)
    OR (status = 'CANCELED' AND decided_at IS NOT NULL)
  ),
  CHECK (NOT is_locked_period_adjustment OR reporting_period_id IS NOT NULL),
  CHECK (request_type <> 'MAKEUP' OR source_audit_log_id IS NOT NULL),
  CHECK (request_type <> 'CORRECTION' OR session_checkin_event_id IS NOT NULL)
);

ALTER TABLE public.attendance_events
  ADD CONSTRAINT attendance_events_request_fk
  FOREIGN KEY (request_id) REFERENCES public.attendance_requests(id);

ALTER TABLE public.attendance_tokens
  ADD CONSTRAINT attendance_tokens_target_checkin_fk
  FOREIGN KEY (target_session_checkin_event_id) REFERENCES public.attendance_events(id);

CREATE TABLE public.anomaly_flags (
  id UUID PRIMARY KEY,
  anomaly_type TEXT NOT NULL CHECK (anomaly_type IN (
    'MULTI_EMPLOYEE_DEVICE', 'SHORT_SESSION', 'OUTSIDE_SHIFT_WINDOW',
    'PHOTO_SAMPLE_MISMATCH', 'IDENTICAL_GPS_STREAK', 'LOW_GPS_ACCURACY_VALUE',
    'DUPLICATE_PHOTO_HASH', 'INACTIVE_EMPLOYEE_14D', 'EXCESSIVE_REQUESTS',
    'SUPERVISOR_100_APPROVAL', 'REPEATED_LOCATION_REJECTIONS'
  )),
  employee_user_id UUID REFERENCES public.employees(user_id),
  site_id UUID NOT NULL REFERENCES public.sites(id),
  attendance_event_id UUID REFERENCES public.attendance_events(id),
  session_checkin_event_id UUID REFERENCES public.attendance_events(id),
  related_user_id UUID REFERENCES public.users(id),
  dedupe_key TEXT NOT NULL UNIQUE,
  details_json JSONB NOT NULL CHECK (jsonb_typeof(details_json) = 'object'),
  review_status TEXT NOT NULL DEFAULT 'OPEN'
    CHECK (review_status IN ('OPEN', 'REVIEWED_NORMAL', 'REVIEWED_ACTION_NEEDED')),
  reviewer_user_id UUID REFERENCES public.users(id),
  review_notes TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (reviewer_user_id IS NULL OR
    (reviewer_user_id <> employee_user_id AND
      (related_user_id IS NULL OR reviewer_user_id <> related_user_id))),
  CHECK ((review_status = 'OPEN' AND reviewer_user_id IS NULL AND reviewed_at IS NULL)
    OR (review_status <> 'OPEN' AND reviewer_user_id IS NOT NULL AND reviewed_at IS NOT NULL))
);

CREATE TABLE public.photo_sample_batches (
  id UUID PRIMARY KEY,
  site_id UUID NOT NULL REFERENCES public.sites(id),
  week_start_date DATE NOT NULL,
  week_end_date DATE NOT NULL,
  selected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by_job TEXT NOT NULL,
  UNIQUE (site_id, week_start_date),
  CHECK (week_end_date >= week_start_date AND week_end_date - week_start_date <= 6)
);

CREATE TABLE public.photo_sample_reviews (
  id UUID PRIMARY KEY,
  batch_id UUID NOT NULL REFERENCES public.photo_sample_batches(id),
  attendance_event_id UUID NOT NULL REFERENCES public.attendance_events(id),
  subject_user_id UUID NOT NULL REFERENCES public.employees(user_id),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'MATCH', 'MISMATCH')),
  reviewed_by_user_id UUID REFERENCES public.users(id),
  review_notes TEXT,
  reviewed_at TIMESTAMPTZ,
  UNIQUE (batch_id, attendance_event_id),
  CHECK (reviewed_by_user_id IS NULL OR reviewed_by_user_id <> subject_user_id),
  CHECK ((status = 'PENDING' AND reviewed_by_user_id IS NULL AND reviewed_at IS NULL)
    OR (status <> 'PENDING' AND reviewed_by_user_id IS NOT NULL AND reviewed_at IS NOT NULL))
);

CREATE TABLE public.chain_heads (
  chain_name TEXT PRIMARY KEY CHECK (chain_name IN ('ATTENDANCE_EVENTS', 'AUDIT_LOGS')),
  last_seq BIGINT NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
  last_hash CHAR(64) NOT NULL CHECK (last_hash ~ '^[0-9a-f]{64}$'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.chain_segment_anchors (
  id UUID PRIMARY KEY,
  chain_name TEXT NOT NULL CHECK (chain_name IN ('ATTENDANCE_EVENTS', 'AUDIT_LOGS')),
  segment_year SMALLINT NOT NULL CHECK (segment_year BETWEEN 2000 AND 9999),
  start_seq BIGINT NOT NULL CHECK (start_seq >= 1),
  end_seq BIGINT NOT NULL CHECK (end_seq >= start_seq),
  start_prev_hash CHAR(64) NOT NULL CHECK (start_prev_hash ~ '^[0-9a-f]{64}$'),
  closing_hash CHAR(64) NOT NULL CHECK (closing_hash ~ '^[0-9a-f]{64}$'),
  row_count BIGINT NOT NULL CHECK (row_count > 0 AND row_count = end_seq - start_seq + 1),
  pruned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  pruned_by_job TEXT NOT NULL,
  UNIQUE (chain_name, segment_year)
);

CREATE TABLE public.integrity_checkpoints (
  id UUID PRIMARY KEY,
  checkpoint_date DATE NOT NULL UNIQUE,
  checkpoint_json JSONB NOT NULL CHECK (jsonb_typeof(checkpoint_json) = 'object'),
  checkpoint_hash CHAR(64) NOT NULL CHECK (checkpoint_hash ~ '^[0-9a-f]{64}$'),
  external_storage_key TEXT NOT NULL,
  email_delivery_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (email_delivery_status IN ('PENDING', 'SENT', 'FAILED')),
  email_attempts INTEGER NOT NULL DEFAULT 0 CHECK (email_attempts >= 0),
  email_sent_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((email_delivery_status = 'SENT') = (email_sent_at IS NOT NULL))
);

CREATE TABLE public.integrity_verification_runs (
  id UUID PRIMARY KEY,
  requested_by_user_id UUID NOT NULL REFERENCES public.users(id),
  status TEXT NOT NULL CHECK (status IN ('INTACT', 'CORRUPTED', 'UNVERIFIABLE')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  result_json JSONB NOT NULL DEFAULT '{}'::JSONB CHECK (jsonb_typeof(result_json) = 'object'),
  backup_restore_incident BOOLEAN NOT NULL DEFAULT FALSE,
  incident_acknowledged_at TIMESTAMPTZ,
  incident_acknowledged_by_user_id UUID REFERENCES public.users(id),
  CHECK (completed_at IS NULL OR completed_at >= started_at),
  CHECK ((incident_acknowledged_at IS NULL) = (incident_acknowledged_by_user_id IS NULL))
);

CREATE TABLE public.compliance_check_runs (
  id UUID PRIMARY KEY,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  passed BOOLEAN,
  failed_rules TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  safe_mode_reason TEXT,
  CHECK (completed_at IS NULL OR completed_at >= started_at),
  CHECK (passed IS DISTINCT FROM TRUE OR cardinality(failed_rules) = 0),
  CHECK (passed IS DISTINCT FROM FALSE OR cardinality(failed_rules) > 0)
);

CREATE TABLE public.weekly_master_reports (
  id UUID PRIMARY KEY,
  week_start_date DATE NOT NULL,
  week_end_date DATE NOT NULL,
  report_json JSONB NOT NULL CHECK (jsonb_typeof(report_json) = 'object'),
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  acknowledged_by_user_id UUID REFERENCES public.users(id),
  acknowledged_at TIMESTAMPTZ,
  UNIQUE (week_start_date, week_end_date),
  CHECK (week_end_date >= week_start_date AND week_end_date - week_start_date <= 6),
  CHECK ((acknowledged_by_user_id IS NULL) = (acknowledged_at IS NULL))
);

CREATE TABLE public.in_app_notifications (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.users(id),
  notification_type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  payload_json JSONB NOT NULL DEFAULT '{}'::JSONB CHECK (jsonb_typeof(payload_json) = 'object'),
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.email_outbox (
  id UUID PRIMARY KEY,
  recipient_email TEXT NOT NULL,
  template_key TEXT NOT NULL,
  payload_json JSONB NOT NULL CHECK (jsonb_typeof(payload_json) = 'object'),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SENDING', 'SENT', 'FAILED')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((status = 'SENT') = (sent_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS public.schema_migrations (
  version TEXT PRIMARY KEY,
  checksum CHAR(64) NOT NULL CHECK (checksum ~ '^[0-9a-f]{64}$'),
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX user_roles_role_user_idx ON public.user_roles (role, user_id);
CREATE INDEX settings_versions_effective_idx ON public.settings_versions (effective_at DESC, version DESC);
CREATE INDEX governance_pending_idx ON public.governance_approval_requests (expires_at) WHERE status = 'PENDING';
CREATE INDEX governance_proposer_created_idx ON public.governance_approval_requests (proposer_user_id, created_at DESC);
CREATE INDEX developer_windows_active_idx ON public.developer_access_windows (expires_at) WHERE revoked_at IS NULL;
CREATE INDEX totp_recovery_codes_user_unused_idx ON public.totp_recovery_codes (user_id, created_at) WHERE used_at IS NULL;
CREATE INDEX employees_site_status_idx ON public.employees (permanent_site_id, employee_status);
CREATE INDEX site_shifts_site_active_idx ON public.site_shifts (site_id) WHERE is_active;
CREATE INDEX site_supervisors_user_active_idx ON public.site_supervisors (user_id, site_id) WHERE is_active;
CREATE INDEX site_assignments_employee_dates_idx ON public.site_assignments (employee_user_id, effective_date DESC);
CREATE INDEX site_assignments_target_dates_idx ON public.site_assignments (target_site_id, effective_date DESC);
CREATE INDEX registered_devices_employee_active_idx ON public.registered_devices (employee_user_id, last_used_at DESC) WHERE status = 'ACTIVE';
CREATE UNIQUE INDEX device_requests_pending_cookie_idx
  ON public.device_registration_requests (employee_user_id, pending_cookie_hash) WHERE status = 'PENDING';
CREATE INDEX device_requests_pending_created_idx
  ON public.device_registration_requests (created_at) WHERE status = 'PENDING';
CREATE INDEX sessions_user_active_idx ON public.sessions (user_id, expires_at) WHERE revoked_at IS NULL;
CREATE INDEX sessions_device_active_idx ON public.sessions (device_id) WHERE device_id IS NOT NULL AND revoked_at IS NULL;
CREATE INDEX auth_rate_limits_blocked_idx ON public.auth_rate_limits (blocked_until) WHERE blocked_until IS NOT NULL;
CREATE INDEX attendance_tokens_employee_active_idx
  ON public.attendance_tokens (employee_user_id, expires_at) WHERE status = 'ISSUED';
CREATE INDEX attendance_tokens_device_idx ON public.attendance_tokens (device_id);
CREATE INDEX attendance_tokens_site_idx ON public.attendance_tokens (site_id);
CREATE INDEX audit_logs_server_timestamp_idx ON public.audit_logs (server_timestamp DESC);
CREATE INDEX audit_logs_actor_timestamp_idx ON public.audit_logs (actor_user_id, server_timestamp DESC);
CREATE INDEX audit_logs_site_timestamp_idx ON public.audit_logs (site_id, server_timestamp DESC);
CREATE INDEX audit_logs_outcome_reason_idx ON public.audit_logs (outcome, reason_code);
CREATE INDEX attendance_events_employee_date_idx ON public.attendance_events (employee_user_id, session_date DESC);
CREATE INDEX attendance_events_site_date_idx ON public.attendance_events (site_id, session_date DESC);
CREATE INDEX attendance_events_photo_hash_idx ON public.attendance_events (photo_hash) WHERE photo_hash IS NOT NULL;
CREATE INDEX attendance_events_paired_idx ON public.attendance_events (paired_checkin_event_id) WHERE paired_checkin_event_id IS NOT NULL;
CREATE UNIQUE INDEX uniq_session_per_employee_date
  ON public.attendance_events (employee_user_id, session_date)
  WHERE event_type = 'CHECK_IN' OR (event_type = 'MAKEUP' AND effective_checkin_at IS NOT NULL);
CREATE UNIQUE INDEX uniq_checkout_per_checkin
  ON public.attendance_events (paired_checkin_event_id)
  WHERE event_type = 'CHECK_OUT' OR (event_type = 'MAKEUP' AND paired_checkin_event_id IS NOT NULL);
CREATE INDEX attendance_photos_retention_idx ON public.attendance_photos (retention_until) WHERE status = 'STORED';
CREATE INDEX attendance_requests_employee_created_idx ON public.attendance_requests (employee_user_id, created_at DESC);
CREATE INDEX attendance_requests_approver_pending_idx
  ON public.attendance_requests (assigned_approver_role, site_id, created_at)
  WHERE status = 'PENDING';
CREATE INDEX attendance_requests_period_idx
  ON public.attendance_requests (reporting_period_id) WHERE reporting_period_id IS NOT NULL;
CREATE UNIQUE INDEX attendance_requests_pending_correction_idx
  ON public.attendance_requests (session_checkin_event_id)
  WHERE request_type = 'CORRECTION' AND status = 'PENDING' AND session_checkin_event_id IS NOT NULL;
CREATE INDEX anomaly_flags_site_created_idx ON public.anomaly_flags (site_id, created_at DESC);
CREATE INDEX anomaly_flags_open_created_idx ON public.anomaly_flags (created_at) WHERE review_status = 'OPEN';
CREATE INDEX anomaly_flags_employee_created_idx
  ON public.anomaly_flags (employee_user_id, created_at DESC) WHERE employee_user_id IS NOT NULL;
CREATE INDEX photo_sample_batches_week_idx ON public.photo_sample_batches (week_start_date DESC);
CREATE INDEX photo_sample_reviews_pending_idx ON public.photo_sample_reviews (batch_id) WHERE status = 'PENDING';
CREATE INDEX chain_segment_anchors_year_idx ON public.chain_segment_anchors (chain_name, segment_year DESC);
CREATE INDEX integrity_verification_runs_started_idx ON public.integrity_verification_runs (started_at DESC);
CREATE INDEX compliance_check_runs_started_idx ON public.compliance_check_runs (started_at DESC);
CREATE INDEX weekly_master_reports_ack_idx ON public.weekly_master_reports (acknowledged_at) WHERE acknowledged_at IS NULL;
CREATE INDEX in_app_notifications_unread_idx ON public.in_app_notifications (user_id, created_at DESC) WHERE read_at IS NULL;
CREATE INDEX email_outbox_pending_idx ON public.email_outbox (next_attempt_at, created_at) WHERE status IN ('PENDING', 'FAILED');

CREATE FUNCTION public.prevent_append_only_mutation() RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_setting('webabsen.retention_prune', TRUE) = 'on'
     AND session_user = 'retention_maintainer'
     AND current_user = 'migrator_role' THEN
    RETURN OLD;
  END IF;

  RAISE EXCEPTION 'Append-only table %.% cannot be mutated', TG_TABLE_SCHEMA, TG_TABLE_NAME
    USING ERRCODE = '55000';
END
$$;

CREATE TRIGGER attendance_events_append_only
  BEFORE UPDATE OR DELETE ON public.attendance_events
  FOR EACH ROW EXECUTE FUNCTION public.prevent_append_only_mutation();
CREATE TRIGGER audit_logs_append_only
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_append_only_mutation();
CREATE TRIGGER chain_segment_anchors_append_only
  BEFORE UPDATE OR DELETE ON public.chain_segment_anchors
  FOR EACH ROW EXECUTE FUNCTION public.prevent_append_only_mutation();

CREATE FUNCTION public.assert_chain_append_order() RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  chain_name_value TEXT;
  chain_last_seq BIGINT;
  chain_last_hash CHAR(64);
BEGIN
  IF TG_TABLE_NAME = 'attendance_events' THEN
    chain_name_value := 'ATTENDANCE_EVENTS';
  ELSE
    chain_name_value := 'AUDIT_LOGS';
  END IF;

  SELECT last_seq, last_hash
    INTO chain_last_seq, chain_last_hash
    FROM public.chain_heads
    WHERE chain_name = chain_name_value
    FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Missing chain head for %', chain_name_value
      USING ERRCODE = '23503';
  END IF;

  IF NEW.seq <> chain_last_seq + 1 OR NEW.prev_hash <> chain_last_hash THEN
    RAISE EXCEPTION 'Invalid sequence or previous hash for %', chain_name_value
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER attendance_events_chain_append_guard
  BEFORE INSERT ON public.attendance_events
  FOR EACH ROW EXECUTE FUNCTION public.assert_chain_append_order();
CREATE TRIGGER audit_logs_chain_append_guard
  BEFORE INSERT ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.assert_chain_append_order();

CREATE FUNCTION public.begin_retention_prune() RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  IF session_user <> 'retention_maintainer' THEN
    RAISE EXCEPTION 'Only retention_maintainer may enter retention-prune mode'
      USING ERRCODE = '42501';
  END IF;

  PERFORM pg_catalog.set_config('webabsen.retention_prune', 'on', TRUE);
END
$$;
REVOKE ALL ON FUNCTION public.begin_retention_prune() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.begin_retention_prune() TO retention_maintainer;

CREATE FUNCTION public.guard_locked_rules_level() RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.locked_rules_level < OLD.locked_rules_level THEN
    RAISE EXCEPTION 'locked_rules_level cannot be decreased'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER system_installation_locked_rules_guard
  BEFORE UPDATE OF locked_rules_level ON public.system_installation
  FOR EACH ROW EXECUTE FUNCTION public.guard_locked_rules_level();

CREATE FUNCTION public.guard_user_role_combination() RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  has_roles BOOLEAN;
BEGIN
  PERFORM pg_advisory_xact_lock(8101, hashtext(NEW.user_id::TEXT));

  SELECT EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = NEW.user_id
      AND (TG_OP <> 'UPDATE' OR ur.role <> OLD.role)
      AND ur.role <> NEW.role
      AND (
        NEW.role = 'AUDITOR'
        OR ur.role = 'AUDITOR'
        OR (NEW.role = 'HR_ADMIN' AND ur.role IN ('SITE_SUPERVISOR', 'EMPLOYEE'))
        OR (ur.role = 'HR_ADMIN' AND NEW.role IN ('SITE_SUPERVISOR', 'EMPLOYEE'))
      )
  ) INTO has_roles;

  IF has_roles THEN
    RAISE EXCEPTION 'Incompatible user roles'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER user_roles_combination_guard
  BEFORE INSERT OR UPDATE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.guard_user_role_combination();

CREATE FUNCTION public.check_active_role_minimums() RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  installation_complete BOOLEAN;
BEGIN
  PERFORM pg_advisory_xact_lock(8102, 1);
  SELECT setup_completed_at IS NOT NULL
    INTO installation_complete
    FROM public.system_installation
    WHERE id = 1;

  IF COALESCE(installation_complete, FALSE) AND (
    (SELECT count(*) FROM public.users u JOIN public.user_roles r ON r.user_id = u.id
      WHERE u.status = 'ACTIVE' AND r.role = 'HR_ADMIN') < 2
    OR
    (SELECT count(*) FROM public.users u JOIN public.user_roles r ON r.user_id = u.id
      WHERE u.status = 'ACTIVE' AND r.role = 'AUDITOR') < 1
  ) THEN
    RAISE EXCEPTION 'At least two active HR Admins and one active Auditor are required'
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER user_roles_minimums_guard
  AFTER INSERT OR UPDATE OR DELETE ON public.user_roles
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.check_active_role_minimums();
CREATE CONSTRAINT TRIGGER users_status_minimums_guard
  AFTER UPDATE ON public.users
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.check_active_role_minimums();

CREATE FUNCTION public.check_user_role_requirements() RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  target_user_id UUID;
  has_employee_role BOOLEAN;
  has_staff_role BOOLEAN;
  has_auditor_role BOOLEAN;
BEGIN
  IF TG_TABLE_NAME = 'user_roles' THEN
    target_user_id := COALESCE(NEW.user_id, OLD.user_id);
  ELSIF TG_TABLE_NAME = 'employees' THEN
    target_user_id := COALESCE(NEW.user_id, OLD.user_id);
  ELSE
    target_user_id := COALESCE(NEW.id, OLD.id);
  END IF;

  SELECT
    COALESCE(bool_or(role = 'EMPLOYEE'), FALSE),
    COALESCE(bool_or(role <> 'EMPLOYEE'), FALSE),
    COALESCE(bool_or(role = 'AUDITOR'), FALSE)
  INTO has_employee_role, has_staff_role, has_auditor_role
  FROM public.user_roles
  WHERE user_id = target_user_id;

  IF has_employee_role AND NOT EXISTS (
    SELECT 1 FROM public.employees WHERE user_id = target_user_id
  ) THEN
    RAISE EXCEPTION 'EMPLOYEE role requires an employees row'
      USING ERRCODE = '23514';
  END IF;

  IF has_staff_role AND EXISTS (
    SELECT 1 FROM public.users
    WHERE id = target_user_id AND (username IS NULL OR password_hash IS NULL)
  ) THEN
    RAISE EXCEPTION 'Non-employee users require username and password_hash'
      USING ERRCODE = '23514';
  END IF;

  IF has_auditor_role AND EXISTS (
    SELECT 1 FROM public.users WHERE id = target_user_id AND email IS NULL
  ) THEN
    RAISE EXCEPTION 'Auditors require an email address'
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER users_role_requirements_guard
  AFTER INSERT OR UPDATE ON public.users
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.check_user_role_requirements();
CREATE CONSTRAINT TRIGGER user_roles_requirements_guard
  AFTER INSERT OR UPDATE OR DELETE ON public.user_roles
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.check_user_role_requirements();
CREATE CONSTRAINT TRIGGER employees_role_requirements_guard
  AFTER INSERT OR UPDATE ON public.employees
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.check_user_role_requirements();

CREATE FUNCTION public.check_active_site_shift_invariants() RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  invalid_site UUID;
  maximum_session_hours NUMERIC;
BEGIN
  SELECT COALESCE(
    (SELECT (class_b_json ->> 'work_session_max_hours')::NUMERIC
      FROM public.settings_versions
      WHERE is_valid
      ORDER BY version DESC
      LIMIT 1),
    16
  ) INTO maximum_session_hours;

  SELECT s.id
  INTO invalid_site
  FROM public.sites s
  WHERE s.status = 'ACTIVE'
    AND (
      EXISTS (
        SELECT 1
        FROM public.employees e
        WHERE e.employee_status = 'ACTIVE'
          AND (
            e.permanent_site_id = s.id
            OR EXISTS (
              SELECT 1 FROM public.site_assignments a
              WHERE a.employee_user_id = e.user_id
                AND a.target_site_id = s.id
                AND a.assignment_type = 'TEMPORARY'
                AND CURRENT_DATE BETWEEN a.effective_date AND a.end_date
            )
          )
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.site_shifts sh
        WHERE sh.site_id = s.id AND sh.is_active
      )
    )
  LIMIT 1;

  IF invalid_site IS NOT NULL THEN
    RAISE EXCEPTION 'Active sites with active employees require at least one active shift (%).', invalid_site
      USING ERRCODE = '23514';
  END IF;

  SELECT s.id
  INTO invalid_site
  FROM public.site_shifts sh
  JOIN public.sites s ON s.id = sh.site_id
  WHERE s.status = 'ACTIVE'
    AND sh.is_active
    AND (
      EXTRACT(EPOCH FROM (sh.end_time - sh.start_time)) / 3600
      + CASE WHEN sh.crosses_midnight THEN 24 ELSE 0 END
    ) > maximum_session_hours - 2
  LIMIT 1;

  IF invalid_site IS NOT NULL THEN
    RAISE EXCEPTION 'Active shift duration must leave two hours below work_session_max_hours (%).', invalid_site
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER site_shifts_invariants_guard
  AFTER INSERT OR UPDATE OR DELETE ON public.site_shifts
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.check_active_site_shift_invariants();
CREATE CONSTRAINT TRIGGER sites_shifts_invariants_guard
  AFTER INSERT OR UPDATE OR DELETE ON public.sites
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.check_active_site_shift_invariants();
CREATE CONSTRAINT TRIGGER employees_shifts_invariants_guard
  AFTER INSERT OR UPDATE OR DELETE ON public.employees
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.check_active_site_shift_invariants();
CREATE CONSTRAINT TRIGGER assignments_shifts_invariants_guard
  AFTER INSERT OR UPDATE OR DELETE ON public.site_assignments
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.check_active_site_shift_invariants();
CREATE CONSTRAINT TRIGGER settings_shifts_invariants_guard
  AFTER INSERT OR UPDATE OR DELETE ON public.settings_versions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.check_active_site_shift_invariants();

CREATE FUNCTION public.check_site_supervisor_role() RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  target_user_id UUID;
  assignment_is_active BOOLEAN;
BEGIN
  target_user_id := COALESCE(NEW.user_id, OLD.user_id);
  assignment_is_active := COALESCE(NEW.is_active, FALSE);

  IF assignment_is_active AND NOT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.users u ON u.id = ur.user_id
    WHERE ur.user_id = target_user_id
      AND ur.role = 'SITE_SUPERVISOR'
      AND u.status = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'Active site supervisors must have an active SITE_SUPERVISOR role'
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER site_supervisors_role_guard
  AFTER INSERT OR UPDATE ON public.site_supervisors
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.check_site_supervisor_role();

CREATE FUNCTION public.check_attendance_photo_match() RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.attendance_events e
    WHERE e.id = NEW.attendance_event_id
      AND e.event_type IN ('CHECK_IN', 'CHECK_OUT')
      AND e.photo_hash = NEW.photo_hash
  ) THEN
    RAISE EXCEPTION 'Photo hash must match a CHECK_IN or CHECK_OUT event'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER attendance_photos_event_hash_guard
  BEFORE INSERT OR UPDATE ON public.attendance_photos
  FOR EACH ROW EXECUTE FUNCTION public.check_attendance_photo_match();

CREATE FUNCTION public.check_setup_minimums() RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.setup_completed_at IS NULL AND NEW.setup_completed_at IS NOT NULL AND (
    (SELECT count(*) FROM public.users u JOIN public.user_roles r ON r.user_id = u.id
      WHERE u.status = 'ACTIVE' AND r.role = 'HR_ADMIN') < 2
    OR
    (SELECT count(*) FROM public.users u JOIN public.user_roles r ON r.user_id = u.id
      WHERE u.status = 'ACTIVE' AND r.role = 'AUDITOR') < 1
    OR NOT EXISTS (
      SELECT 1 FROM public.sites s
      WHERE s.status = 'ACTIVE'
        AND EXISTS (SELECT 1 FROM public.site_shifts sh WHERE sh.site_id = s.id AND sh.is_active)
        AND EXISTS (SELECT 1 FROM public.site_supervisors ss WHERE ss.site_id = s.id AND ss.is_active)
    )
  ) THEN
    RAISE EXCEPTION 'Installation requires two active HR Admins, one active Auditor, and an active supervised site with a shift'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER system_installation_setup_minimums_guard
  BEFORE UPDATE OF setup_completed_at ON public.system_installation
  FOR EACH ROW EXECUTE FUNCTION public.check_setup_minimums();

CREATE FUNCTION public.prevent_employee_deletion() RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'Employee records cannot be deleted; deactivate the employee instead'
    USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER employees_no_delete
  BEFORE DELETE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.prevent_employee_deletion();

INSERT INTO public.chain_heads (chain_name, last_seq, last_hash)
VALUES
  ('ATTENDANCE_EVENTS', 0, '5497bd7538dee238ee7a37467f54685cb909f5214392d808b3c97aeb1b212d0e'),
  ('AUDIT_LOGS', 0, 'c0c002ed46656df07751bf481000aa115bee08f9c2b7f8a0b2dda180b61cc56e');

GRANT USAGE ON SCHEMA public TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.users, public.user_roles, public.settings_versions,
  public.governance_approval_requests, public.developer_access_windows,
  public.totp_recovery_codes, public.employees, public.sites,
  public.site_shifts, public.site_supervisors, public.site_assignments,
  public.registered_devices, public.device_registration_requests,
  public.sessions, public.auth_rate_limits, public.attendance_tokens,
  public.attendance_photos, public.attendance_requests,
  public.reporting_periods, public.anomaly_flags,
  public.photo_sample_batches, public.photo_sample_reviews,
  public.integrity_checkpoints, public.integrity_verification_runs,
  public.compliance_check_runs, public.weekly_master_reports,
  public.in_app_notifications, public.email_outbox
TO app_user;
GRANT SELECT, INSERT ON public.attendance_events, public.audit_logs, public.chain_segment_anchors TO app_user;
GRANT SELECT, UPDATE ON public.chain_heads TO app_user;
GRANT SELECT, INSERT, UPDATE ON public.system_installation TO app_user;
GRANT SELECT ON public.schema_migrations TO app_user;

REVOKE UPDATE, DELETE, TRUNCATE ON public.attendance_events, public.audit_logs, public.chain_segment_anchors FROM app_user;
REVOKE ALL ON public.schema_migrations FROM app_user;
