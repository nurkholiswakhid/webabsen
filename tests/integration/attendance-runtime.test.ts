import pg from "pg";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hash } from "@node-rs/argon2";
import { buildApplication } from "../../src/modules/infra/application.ts";
import { loadEnvironment } from "../../src/modules/infra/environment.ts";

const { Pool } = pg;

describe("attendance runtime integration", () => {
  const config = loadEnvironment();
  const migrator = new Pool({ connectionString: config.MIGRATOR_DATABASE_URL });
  let app: Awaited<ReturnType<typeof buildApplication>>;
  const employeeId = randomUUID();
  const siteId = randomUUID();
  const employeeCode = `RUNTIME-ATT-${randomUUID().slice(0, 8)}`;

  beforeAll(async () => {
    app = await buildApplication(config);
    await migrator.query(
      `INSERT INTO sites (id, code, name, center_lat, center_lng, timezone)
       VALUES ($1,$2,'Runtime Attendance Site',-6.2,106.8,'Asia/Jakarta')
       ON CONFLICT (id) DO NOTHING`,
      [siteId, `ATT-${randomUUID().slice(0, 8)}`],
    );
    await migrator.query(
      `INSERT INTO site_shifts (
         id, site_id, name, start_time, end_time, applicable_days, crosses_midnight
       ) VALUES ($1,$2,'Runtime Shift','08:00','17:00',
         ARRAY[1,2,3,4,5]::SMALLINT[], FALSE)`,
      [randomUUID(), siteId],
    );
    await migrator.query(
      `INSERT INTO settings_versions (version, class_a_json, class_b_json, change_reason)
       VALUES (991, '{}'::jsonb, '{"gps_accuracy_threshold_m":50}'::jsonb, 'Runtime test')
       ON CONFLICT (version) DO UPDATE SET is_valid = TRUE`,
    );
    await migrator.query(
      `INSERT INTO users (id, full_name, status) VALUES ($1,'Runtime Attendee','ACTIVE')`,
      [employeeId],
    );
    await migrator.query(
      `INSERT INTO employees (
         user_id, employee_code, pin_hash, employee_status,
         permanent_site_id, confirmation_deadline_at
       ) VALUES ($1,$2,$3,'ACTIVE',$4,NOW()+INTERVAL '14 days')`,
      [employeeId, employeeCode, await hash("736214"), siteId],
    );
    await migrator.query(
      `INSERT INTO user_roles (user_id, role) VALUES ($1,'EMPLOYEE')`,
      [employeeId],
    );
  });

  afterAll(async () => {
    await migrator.query("DELETE FROM sessions WHERE user_id = $1", [
      employeeId,
    ]);
    await migrator.query(
      "DELETE FROM registered_devices WHERE employee_user_id = $1",
      [employeeId],
    );
    await migrator.query(
      "UPDATE employees SET employee_status = 'INACTIVE' WHERE user_id = $1",
      [employeeId],
    );
    await migrator.query("DELETE FROM settings_versions WHERE version = 991");
    await app.close();
    await migrator.end();
  });

  it("enforces GPS denial and rejects missing token with Appendix B codes", async () => {
    const login = await app.inject({
      method: "POST",
      url: "/api/v1/auth/employee/login",
      headers: { "x-requested-with": "XMLHttpRequest" },
      payload: {
        employee_code: employeeCode,
        pin: "736214",
        client_device_attrs: {},
      },
    });
    expect(login.statusCode).toBe(200);
    const setCookie = login.headers["set-cookie"];
    const cookie = Array.isArray(setCookie)
      ? setCookie.map((value) => value.split(";")[0]).join("; ")
      : setCookie!.split(";")[0];

    const denied = await app.inject({
      method: "POST",
      url: "/api/v1/attendance/stage1",
      headers: { cookie, "x-requested-with": "XMLHttpRequest" },
      payload: { intended_type: "CHECK_IN", gps_status: "DENIED" },
    });
    expect(denied.statusCode).toBe(422);
    expect(JSON.parse(denied.body).error.code).toBe("LOKASI-IZIN-DITOLAK");

    const missingToken = await app.inject({
      method: "POST",
      url: "/api/v1/attendance/stage2",
      headers: { cookie, "x-requested-with": "XMLHttpRequest" },
      payload: {
        attendance_token: "00000000000000000000000000000000",
        gps_status: "OK",
        lat: -6.2,
        lng: 106.8,
        accuracy_m: 10,
      },
    });
    expect(missingToken.statusCode).toBe(400);
    expect(JSON.parse(missingToken.body).error.code).toBe("TOKEN-TIDAK-VALID");
  });
});
