import pg from "pg";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hash } from "@node-rs/argon2";
import { buildApplication } from "../../src/modules/infra/application.ts";
import { loadEnvironment } from "../../src/modules/infra/environment.ts";

const { Pool } = pg;

describe("authentication runtime integration", () => {
  const config = loadEnvironment();
  const migrator = new Pool({ connectionString: config.MIGRATOR_DATABASE_URL });
  let app: Awaited<ReturnType<typeof buildApplication>>;
  const employeeCode = `RUNTIME-AUTH-${randomUUID().slice(0, 8)}`;
  const employeeId = randomUUID();
  const siteId = randomUUID();

  beforeAll(async () => {
    app = await buildApplication(config);
    await migrator.query(
      `INSERT INTO sites (id, code, name, center_lat, center_lng, timezone)
       VALUES ($1,$2,'Runtime Auth Site',-6.2,106.8,'Asia/Jakarta')
       ON CONFLICT (id) DO NOTHING`,
      [siteId, `AUTH-${randomUUID().slice(0, 8)}`],
    );
    await migrator.query(
      `INSERT INTO site_shifts (
         id, site_id, name, start_time, end_time, applicable_days, crosses_midnight
       ) VALUES ($1,$2,'Runtime Shift','08:00','17:00',
         ARRAY[1,2,3,4,5]::SMALLINT[], FALSE)`,
      [randomUUID(), siteId],
    );
    const pinHash = await hash("736214");
    await migrator.query(
      `INSERT INTO users (id, full_name, status)
       VALUES ($1,'Runtime Employee','ACTIVE')`,
      [employeeId],
    );
    await migrator.query(
      `INSERT INTO employees (
         user_id, employee_code, pin_hash, employee_status,
         permanent_site_id, confirmation_deadline_at
       ) VALUES ($1,$2,$3,'ACTIVE',$4,NOW()+INTERVAL '14 days')`,
      [employeeId, employeeCode, pinHash, siteId],
    );
    await migrator.query(
      `INSERT INTO user_roles (user_id, role) VALUES ($1,'EMPLOYEE')`,
      [employeeId],
    );
  });

  afterAll(async () => {
    await migrator.query(
      "UPDATE employees SET employee_status = 'INACTIVE' WHERE user_id = $1",
      [employeeId],
    );
    await app.close();
    await migrator.end();
  });

  it("rejects missing auth and validates employee login then logout", async () => {
    const csrfWithoutHeader = await app.inject({
      method: "POST",
      url: "/api/v1/auth/logout",
      headers: { origin: "https://attacker.example" },
    });
    expect(csrfWithoutHeader.statusCode).toBe(403);

    const missing = await app.inject({
      method: "GET",
      url: "/api/v1/attendance/status",
    });
    expect(missing.statusCode).toBe(401);

    const invalid = await app.inject({
      method: "POST",
      url: "/api/v1/auth/employee/login",
      headers: { "x-requested-with": "XMLHttpRequest" },
      payload: {
        employee_code: employeeCode,
        pin: "111111",
        client_device_attrs: {},
      },
    });
    expect(invalid.statusCode).toBe(401);

    const valid = await app.inject({
      method: "POST",
      url: "/api/v1/auth/employee/login",
      headers: { "x-requested-with": "XMLHttpRequest" },
      payload: {
        employee_code: employeeCode,
        pin: "736214",
        client_device_attrs: {},
      },
    });
    expect(valid.statusCode).toBe(200);
    const setCookie = valid.headers["set-cookie"];
    expect(setCookie).toBeDefined();

    const cookie = Array.isArray(setCookie)
      ? setCookie.map((value) => value.split(";")[0]).join("; ")
      : setCookie!.split(";")[0];
    const status = await app.inject({
      method: "GET",
      url: "/api/v1/attendance/status",
      headers: { cookie },
    });
    expect(status.statusCode).toBe(200);

    const logout = await app.inject({
      method: "POST",
      url: "/api/v1/auth/logout",
      headers: { "x-requested-with": "XMLHttpRequest", cookie },
    });
    expect(logout.statusCode).toBe(204);
  });
});
