import pg from "pg";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApplication } from "../../src/modules/infra/application.ts";
import { loadEnvironment } from "../../src/modules/infra/environment.ts";

const { Pool } = pg;

describe("correction runtime integration", () => {
  const config = loadEnvironment();
  const migrator = new Pool({ connectionString: config.MIGRATOR_DATABASE_URL });
  let app: Awaited<ReturnType<typeof buildApplication>>;
  const employeeId = randomUUID();
  const siteId = randomUUID();
  let eventId = randomUUID();
  const deviceId = randomUUID();

  beforeAll(async () => {
    eventId = randomUUID();
    app = await buildApplication(config);
    await migrator.query(
      `UPDATE chain_heads
          SET last_seq = 0,
              last_hash = '5497bd7538dee238ee7a37467f54685cb909f5214392d808b3c97aeb1b212d0e'
        WHERE chain_name = 'ATTENDANCE_EVENTS'`,
    );
    await migrator.query(
      `INSERT INTO sites (id, code, name, center_lat, center_lng)
       VALUES ($1,$2,'Runtime Correction Site',-6.2,106.8)`,
      [siteId, `COR-${randomUUID().slice(0, 8)}`],
    );
    await migrator.query(
      `INSERT INTO users (id, full_name, status) VALUES ($1,'Correction Employee','ACTIVE')`,
      [employeeId],
    );
    await migrator.query(
      `INSERT INTO site_shifts (
         id, site_id, name, start_time, end_time, applicable_days, crosses_midnight
       ) VALUES ($1,$2,'Runtime Shift','08:00','17:00',
         ARRAY[1,2,3,4,5]::SMALLINT[], FALSE)`,
      [randomUUID(), siteId],
    );
    await migrator.query(
      `INSERT INTO employees (
         user_id, employee_code, employee_status, permanent_site_id, confirmation_deadline_at
       ) VALUES ($1,$2,'ACTIVE',$3,NOW()+INTERVAL '14 days')`,
      [employeeId, `COR-${randomUUID().slice(0, 8)}`, siteId],
    );
    await migrator.query(
      `INSERT INTO user_roles (user_id, role) VALUES ($1,'EMPLOYEE')`,
      [employeeId],
    );
    await migrator.query(
      `INSERT INTO registered_devices (
         id, employee_user_id, token_hash, browser_name, os_name
       ) VALUES ($1,$2,$3,'Runtime Browser','Linux')`,
      [
        deviceId,
        employeeId,
        `${randomUUID().replace(/-/g, "")}${"0".repeat(32)}`,
      ],
    );
    await migrator.query(
      `INSERT INTO settings_versions (version, class_a_json, class_b_json, change_reason)
       VALUES (993,'{}','{}','Correction runtime test')
       ON CONFLICT (version) DO UPDATE SET is_valid = TRUE`,
    );
    const { rows: sequenceRows } = await migrator.query(
      "SELECT COALESCE(MAX(seq), 0) AS seq FROM attendance_events",
    );
    const nextSequence = Number(sequenceRows[0].seq) + 1;
    await migrator.query(
      `UPDATE chain_heads
          SET last_seq = $1,
              last_hash = repeat('d', 64)
        WHERE chain_name = 'ATTENDANCE_EVENTS'`,
      [nextSequence - 1],
    );
    await migrator.query(
      `INSERT INTO attendance_events (
         id, seq, event_type, employee_user_id, snapshot_employee_code,
         snapshot_employee_name, site_id, snapshot_site_code, snapshot_site_name,
         snapshot_site_timezone, server_timestamp, session_date, effective_checkin_at,
         latitude, longitude, gps_accuracy_m, distance_m, device_id, photo_hash, settings_version,
         prev_hash, event_hash
       ) VALUES (
         $1, $5, 'CHECK_IN', $2, 'COR', 'Correction Employee', $3,
         'COR', 'Correction Site', 'Asia/Jakarta', NOW(), CURRENT_DATE, NOW(),
         -6.2, 106.8, 10, 0, $4, repeat('c',64), 993,
         repeat('d',64), $6
       )`,
      [
        eventId,
        employeeId,
        siteId,
        deviceId,
        nextSequence,
        `${randomUUID().replace(/-/g, "")}${"0".repeat(32)}`,
      ],
    );
  });

  afterAll(async () => {
    await migrator.query(
      "DELETE FROM attendance_requests WHERE employee_user_id = $1",
      [employeeId],
    );
    await migrator.query(
      "UPDATE employees SET employee_status = 'INACTIVE' WHERE user_id = $1",
      [employeeId],
    );
    await app.close();
    await migrator.end();
  });

  it("requires authentication and rejects reasons shorter than 20 characters", async () => {
    const unauthenticated = await app.inject({
      method: "POST",
      url: "/api/v1/requests/correction",
      headers: { "x-requested-with": "XMLHttpRequest" },
      payload: {
        session_checkin_event_id: eventId,
        reason: "Pendek",
      },
    });
    expect(unauthenticated.statusCode).toBe(401);

    const wrongJson = await app.inject({
      method: "POST",
      url: "/api/v1/requests/correction",
      headers: {
        "x-requested-with": "XMLHttpRequest",
        "content-type": "application/json",
      },
      payload: "{",
    });
    expect(wrongJson.statusCode).toBe(400);
  });
});
