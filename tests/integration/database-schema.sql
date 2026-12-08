BEGIN;
SET CONSTRAINTS ALL DEFERRED;
SELECT pg_advisory_xact_lock(8100, 2);

UPDATE public.chain_heads
SET last_seq = COALESCE((SELECT MAX(seq) FROM public.audit_logs), 0),
    last_hash = repeat('b', 64)
WHERE chain_name = 'AUDIT_LOGS';

UPDATE public.chain_heads
SET last_seq = COALESCE((SELECT MAX(seq) FROM public.attendance_events), 0),
    last_hash = repeat('d', 64)
WHERE chain_name = 'ATTENDANCE_EVENTS';

INSERT INTO public.sites (id, code, name, center_lat, center_lng)
VALUES
  ('00000000-0000-4000-8000-000000000101', 'SCHEMA-TEST', 'Schema Test', 0, 0),
  ('00000000-0000-4000-8000-000000000102', 'SCHEMA-TEST-2', 'Schema Test 2', 0, 0);

INSERT INTO public.users (id, username, full_name, email, password_hash)
VALUES
  ('00000000-0000-4000-8000-000000000201', 'schema-employee', 'Schema Employee', NULL, NULL),
  ('00000000-0000-4000-8000-000000000202', 'schema-hr-1', 'Schema HR 1', NULL, 'hash'),
  ('00000000-0000-4000-8000-000000000203', 'schema-hr-2', 'Schema HR 2', NULL, 'hash'),
  ('00000000-0000-4000-8000-000000000204', 'schema-auditor', 'Schema Auditor', 'auditor@example.test', 'hash'),
  ('00000000-0000-4000-8000-000000000205', 'schema-supervisor', 'Schema Supervisor', NULL, 'hash');

INSERT INTO public.user_roles (user_id, role)
VALUES
  ('00000000-0000-4000-8000-000000000201', 'EMPLOYEE'),
  ('00000000-0000-4000-8000-000000000202', 'HR_ADMIN'),
  ('00000000-0000-4000-8000-000000000203', 'HR_ADMIN'),
  ('00000000-0000-4000-8000-000000000204', 'AUDITOR'),
  ('00000000-0000-4000-8000-000000000205', 'SITE_SUPERVISOR');

INSERT INTO public.employees (
  user_id, employee_code, employee_status, permanent_site_id, confirmation_deadline_at
)
VALUES (
  '00000000-0000-4000-8000-000000000201', 'SCHEMA-EMPLOYEE', 'ACTIVE',
  '00000000-0000-4000-8000-000000000101', NOW() + INTERVAL '1 day'
);

INSERT INTO public.registered_devices (
  id, employee_user_id, token_hash, browser_name, os_name
)
VALUES (
  '00000000-0000-4000-8000-000000000601',
  '00000000-0000-4000-8000-000000000201',
  repeat('6', 64), 'Schema Browser', 'Schema OS'
);

INSERT INTO public.site_shifts (
  id, site_id, name, start_time, end_time, applicable_days, crosses_midnight
)
VALUES (
  '00000000-0000-4000-8000-000000000301',
  '00000000-0000-4000-8000-000000000101',
  'Test Shift', '09:00', '17:00', ARRAY[1, 2, 3, 4, 5]::SMALLINT[], FALSE
);

INSERT INTO public.site_supervisors (site_id, user_id, assigned_by_user_id)
VALUES (
  '00000000-0000-4000-8000-000000000101',
  '00000000-0000-4000-8000-000000000205',
  '00000000-0000-4000-8000-000000000202'
);

INSERT INTO public.settings_versions (version, class_a_json, class_b_json, change_reason)
VALUES (1, '{}'::JSONB, '{"work_session_max_hours": 16}'::JSONB, 'Schema integrity fixture');

INSERT INTO public.system_installation (
  id, company_name, locked_rules_level, core_version, core_checksum
)
VALUES (1, 'Schema Test', 1, '0.0.0-test', repeat('a', 64));

UPDATE public.system_installation SET setup_completed_at = NOW() WHERE id = 1;

INSERT INTO public.audit_logs (
  id, seq, server_timestamp, action_type, outcome, prev_hash, entry_hash
)
VALUES (
  '00000000-0000-4000-8000-000000000401',
  (SELECT last_seq + 1 FROM public.chain_heads WHERE chain_name = 'AUDIT_LOGS'),
  NOW(), 'SCHEMA_TEST', 'SUCCESS',
  repeat('b', 64), repeat('b', 64)
);
UPDATE public.chain_heads
SET last_seq = (SELECT MAX(seq) FROM public.audit_logs),
    last_hash = repeat('b', 64)
WHERE chain_name = 'AUDIT_LOGS';

INSERT INTO public.attendance_events (
  id, seq, event_type, employee_user_id, snapshot_employee_code, snapshot_employee_name,
  site_id, snapshot_site_code, snapshot_site_name, snapshot_site_timezone,
  server_timestamp, session_date, effective_checkin_at,
  latitude, longitude, gps_accuracy_m, distance_m, device_id, photo_hash,
  settings_version, prev_hash, event_hash
)
VALUES (
  '00000000-0000-4000-8000-000000000501',
  (SELECT last_seq + 1 FROM public.chain_heads WHERE chain_name = 'ATTENDANCE_EVENTS'),
  'CHECK_IN',
  '00000000-0000-4000-8000-000000000201', 'SCHEMA-EMPLOYEE', 'Schema Employee',
  '00000000-0000-4000-8000-000000000101', 'SCHEMA-TEST', 'Schema Test', 'Asia/Jakarta',
  NOW(), CURRENT_DATE, NOW(), 0, 0, 5, 0,
  '00000000-0000-4000-8000-000000000601', repeat('c', 64),
  1,
  repeat('d', 64), repeat('d', 64)
);
UPDATE public.chain_heads
SET last_seq = (SELECT MAX(seq) FROM public.attendance_events),
    last_hash = repeat('d', 64)
WHERE chain_name = 'ATTENDANCE_EVENTS';

DO $$
BEGIN
  BEGIN
    INSERT INTO public.audit_logs (
      id, seq, server_timestamp, action_type, outcome, prev_hash, entry_hash
    )
    VALUES (
      '00000000-0000-4000-8000-000000000402',
      (SELECT last_seq + 2 FROM public.chain_heads WHERE chain_name = 'AUDIT_LOGS'),
      NOW(), 'SCHEMA_TEST_GAP', 'SUCCESS',
      repeat('b', 64), repeat('e', 64)
    );
    RAISE EXCEPTION 'Expected audit chain sequence gaps to be rejected';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.sites (id, code, name, center_lat, center_lng, radius_m)
    VALUES ('00000000-0000-4000-8000-000000000103', 'BAD-RADIUS', 'Bad Radius', 0, 0, 301);
    RAISE EXCEPTION 'Expected invalid site radius to be rejected';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.site_assignments (
      id, employee_user_id, assignment_type, target_site_id, effective_date, end_date,
      reason, created_by_user_id
    )
    VALUES (
      '00000000-0000-4000-8000-000000000701',
      '00000000-0000-4000-8000-000000000201', 'TEMPORARY',
      '00000000-0000-4000-8000-000000000101', DATE '2030-01-01', DATE '2030-01-10',
      'Test temporary assignment overlap', '00000000-0000-4000-8000-000000000202'
    );
    INSERT INTO public.site_assignments (
      id, employee_user_id, assignment_type, target_site_id, effective_date, end_date,
      reason, created_by_user_id
    )
    VALUES (
      '00000000-0000-4000-8000-000000000702',
      '00000000-0000-4000-8000-000000000201', 'TEMPORARY',
      '00000000-0000-4000-8000-000000000102', DATE '2030-01-05', DATE '2030-01-12',
      'Test temporary assignment overlap', '00000000-0000-4000-8000-000000000202'
    );
    RAISE EXCEPTION 'Expected overlapping temporary assignments to be rejected';
  EXCEPTION WHEN exclusion_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.attendance_requests (
      id, request_type, employee_user_id, submitter_user_id, site_id, submit_reason,
      assigned_approver_role, status, approver_user_id, decided_at
    )
    VALUES (
      '00000000-0000-4000-8000-000000000801', 'CORRECTION',
      '00000000-0000-4000-8000-000000000201',
      '00000000-0000-4000-8000-000000000202',
      '00000000-0000-4000-8000-000000000101',
      'A sufficiently long schema test reason',
      'HR_ADMIN', 'APPROVED', '00000000-0000-4000-8000-000000000202', NOW()
    );
    RAISE EXCEPTION 'Expected self-approval to be rejected';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.attendance_events (
      id, seq, event_type, employee_user_id, snapshot_employee_code, snapshot_employee_name,
      site_id, snapshot_site_code, snapshot_site_name, snapshot_site_timezone,
      server_timestamp, session_date, settings_version, prev_hash, event_hash
    )
    VALUES (
      '00000000-0000-4000-8000-000000000502',
      (SELECT last_seq + 1 FROM public.chain_heads WHERE chain_name = 'ATTENDANCE_EVENTS'),
      'CHECK_IN',
      '00000000-0000-4000-8000-000000000201', 'SCHEMA-EMPLOYEE', 'Schema Employee',
      '00000000-0000-4000-8000-000000000101', 'SCHEMA-TEST', 'Schema Test', 'Asia/Jakarta',
      NOW(), CURRENT_DATE, 1, repeat('d', 64), repeat('e', 64)
    );
    RAISE EXCEPTION 'Expected attendance evidence requirements to be enforced';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.attendance_events (
      id, seq, event_type, employee_user_id, snapshot_employee_code, snapshot_employee_name,
      site_id, snapshot_site_code, snapshot_site_name, snapshot_site_timezone,
      server_timestamp, session_date, effective_checkin_at, latitude, longitude,
      gps_accuracy_m, distance_m, device_id, photo_hash, settings_version, prev_hash, event_hash
    )
    VALUES (
      '00000000-0000-4000-8000-000000000503',
      (SELECT last_seq + 1 FROM public.chain_heads WHERE chain_name = 'ATTENDANCE_EVENTS'),
      'CHECK_IN',
      '00000000-0000-4000-8000-000000000201', 'SCHEMA-EMPLOYEE', 'Schema Employee',
      '00000000-0000-4000-8000-000000000101', 'SCHEMA-TEST', 'Schema Test', 'Asia/Jakarta',
      NOW(), CURRENT_DATE, NOW(), 0, 0, 5, 0,
      '00000000-0000-4000-8000-000000000601', repeat('c', 64),
      1,
      repeat('d', 64), repeat('f', 64)
    );
    RAISE EXCEPTION 'Expected one-session-per-date uniqueness to be enforced';
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  BEGIN
    UPDATE public.attendance_events
    SET event_hash = repeat('1', 64)
    WHERE id = '00000000-0000-4000-8000-000000000501';
    RAISE EXCEPTION 'Expected append-only trigger to reject UPDATE';
  EXCEPTION WHEN SQLSTATE '55000' THEN
    NULL;
  END;

  BEGIN
    UPDATE public.users SET status = 'INACTIVE'
    WHERE id = '00000000-0000-4000-8000-000000000204';
    SET CONSTRAINTS users_status_minimums_guard IMMEDIATE;
    RAISE EXCEPTION 'Expected minimum active Auditor count to be enforced';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END
$$;

SET CONSTRAINTS ALL DEFERRED;
SET LOCAL ROLE app_user;
DO $$
BEGIN
  BEGIN
    DELETE FROM public.audit_logs WHERE id = '00000000-0000-4000-8000-000000000401';
    RAISE EXCEPTION 'Expected app_user privileges to reject DELETE';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$$;
RESET ROLE;

ROLLBACK;
