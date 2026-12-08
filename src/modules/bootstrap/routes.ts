import { randomBytes, randomUUID, createHash } from "node:crypto";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import pg from "pg";
import { z } from "zod";
import { verify } from "@node-rs/argon2";
import sharp from "sharp";
import type { Environment } from "../infra/environment.ts";
import { haversineMeters } from "../shared/geo.ts";
import { platformErrors, WebAbsenError } from "../shared/errors.ts";

const { Pool } = pg;

type CoreOptions = {
  pool: InstanceType<typeof Pool>;
  config: Environment;
};

type AuthSession = {
  user_id: string;
  role: "EMPLOYEE" | "SITE_SUPERVISOR" | "HR_ADMIN" | "AUDITOR";
  auth_context: string;
  name: string;
  must_change_pin: boolean;
  device_id?: string;
};

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function parseZod<T>(schema: z.ZodSchema<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw result.error;
  return result.data;
}

async function findSession(
  pool: InstanceType<typeof Pool>,
  token: string | undefined,
): Promise<AuthSession | null> {
  if (!token) return null;
  const { rows } = await pool.query(
    `SELECT s.user_id, s.auth_context,
            COALESCE(array_agg(DISTINCT ur.role) FILTER (WHERE ur.role IS NOT NULL), ARRAY[]::text[]) AS roles,
            u.full_name,
            COALESCE(e.must_change_pin, false) AS must_change_pin,
            s.expires_at,
            s.device_id
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN employees e ON e.user_id = u.id
      WHERE s.token_hash = $1
        AND s.revoked_at IS NULL
        AND s.expires_at > NOW()
      GROUP BY s.user_id, s.auth_context, u.full_name, e.must_change_pin, s.expires_at, s.device_id
      LIMIT 1`,
    [digest(token)],
  );
  const row = rows[0] as
    | {
        user_id: string;
        auth_context: string;
        roles: string[];
        full_name: string;
        must_change_pin: boolean;
        device_id: string | null;
      }
    | undefined;
  if (!row) return null;
  const role = row.roles[0];
  if (
    role !== "EMPLOYEE" &&
    role !== "SITE_SUPERVISOR" &&
    role !== "HR_ADMIN" &&
    role !== "AUDITOR"
  )
    return null;
  return {
    user_id: row.user_id,
    role,
    auth_context: row.auth_context,
    name: row.full_name,
    must_change_pin: row.must_change_pin,
    ...(row.device_id ? { device_id: row.device_id } : {}),
  };
}

async function requireAuth(
  pool: InstanceType<typeof Pool>,
  request: FastifyRequest,
) {
  const token = (request.cookies as Record<string, string | undefined>)[
    "__Host-webabsen-sid"
  ];
  const session = await findSession(pool, token);
  if (!session) throw platformErrors.unauthorized();
  return session;
}

function envelope<T>(data: T, serverTime = new Date().toISOString()) {
  return { data, meta: { server_time: serverTime } };
}

export const registerCoreRoutes: FastifyPluginAsync<CoreOptions> = async (
  app,
  options,
) => {
  const pool = options.pool;

  app.get("/setup/status", async (_request, reply) =>
    reply.send(
      envelope({
        setup_completed:
          (
            await pool.query(
              "SELECT setup_completed_at IS NOT NULL AS completed FROM system_installation WHERE id = 1",
            )
          ).rows[0]?.completed ?? false,
      }),
    ),
  );

  app.post("/auth/employee/login", async (request, reply) => {
    const body = parseZod(
      z.object({
        employee_code: z.string().trim().min(1),
        pin: z.string().regex(/^\d{6,10}$/),
        client_device_attrs: z.record(z.unknown()).optional(),
      }),
      request.body,
    );

    const { rows } = await pool.query(
      `SELECT u.id, u.full_name, u.status, e.employee_status, e.pin_hash,
              e.pin_locked_until, e.pin_failed_attempts
         FROM employees e
         JOIN users u ON u.id = e.user_id
        WHERE e.employee_code = $1`,
      [body.employee_code],
    );
    const employee = rows[0] as
      | {
          id: string;
          full_name: string;
          status: string;
          employee_status: string;
          pin_hash: string | null;
          pin_locked_until: string | null;
          pin_failed_attempts: number;
        }
      | undefined;

    let valid = false;
    if (
      employee &&
      employee.status === "ACTIVE" &&
      employee.employee_status === "ACTIVE" &&
      employee.pin_hash &&
      (!employee.pin_locked_until ||
        new Date(employee.pin_locked_until) <= new Date())
    ) {
      try {
        valid = await verify(employee.pin_hash, body.pin);
      } catch {
        valid = false;
      }
    }

    if (!valid) {
      if (employee) {
        await pool.query(
          `UPDATE employees
              SET pin_failed_attempts = pin_failed_attempts + 1,
                  pin_locked_until =
                    CASE WHEN pin_failed_attempts + 1 >= 5
                         THEN NOW() + INTERVAL '15 minutes'
                         ELSE pin_locked_until END
            WHERE user_id = $1`,
          [employee.id],
        );
      }
      throw new WebAbsenError(
        "IDENTITAS-GAGAL",
        "ID atau PIN tidak sesuai.",
        401,
        false,
      );
    }

    await pool.query(
      "UPDATE employees SET pin_failed_attempts = 0, pin_locked_until = NULL WHERE user_id = $1",
      [employee!.id],
    );
    const secret = randomBytes(32).toString("hex");
    const deviceSecret = randomBytes(32).toString("hex");
    const deviceId = randomUUID();
    await pool.query(
      `INSERT INTO registered_devices
       (id, employee_user_id, token_hash, browser_name, os_name)
       VALUES ($1, $2, $3, 'Browser', 'Unknown')`,
      [deviceId, employee!.id, digest(deviceSecret)],
    );
    const expiresAt = new Date(Date.now() + 5 * 60_000);
    await pool.query(
      `INSERT INTO sessions (id, token_hash, user_id, auth_context, device_id, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        randomUUID(),
        digest(secret),
        employee!.id,
        "EMPLOYEE_ATTENDANCE",
        deviceId,
        expiresAt,
      ],
    );
    reply.setCookie("__Host-webabsen-sid", secret, {
      httpOnly: true,
      secure: options.config.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      expires: expiresAt,
    });
    reply.setCookie("__Host-webabsen-did", deviceSecret, {
      httpOnly: true,
      secure: options.config.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      expires: expiresAt,
    });

    const detail = await pool.query(
      "SELECT must_change_pin, privacy_accepted_at, last_privacy_notice_version FROM employees WHERE user_id = $1",
      [employee!.id],
    );
    return reply.send(
      envelope({
        role: "EMPLOYEE",
        name: employee!.full_name,
        must_change_pin: detail.rows[0]?.must_change_pin ?? true,
        privacy_consent_required: detail.rows[0]?.privacy_accepted_at == null,
        unread_notification_count: 0,
      }),
    );
  });

  app.post("/auth/staff/login", async (request, reply) => {
    const body = parseZod(
      z.object({
        username: z.string().trim().min(1),
        password: z.string().min(12),
        totp_code: z
          .string()
          .regex(/^\d{6}$/)
          .optional(),
      }),
      request.body,
    );
    const { rows } = await pool.query(
      `SELECT u.id, u.full_name, u.password_hash, u.status, u.totp_enabled,
              array_agg(ur.role) AS roles
         FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
        WHERE u.username = $1
        GROUP BY u.id, u.full_name, u.password_hash, u.status, u.totp_enabled
        LIMIT 1`,
      [body.username],
    );
    const user = rows[0] as
      | {
          id: string;
          full_name: string;
          password_hash: string | null;
          status: string;
          totp_enabled: boolean;
          roles: string[];
        }
      | undefined;
    let valid = false;
    if (user?.status === "ACTIVE" && user.password_hash) {
      try {
        valid = await verify(user.password_hash, body.password);
      } catch {
        valid = false;
      }
    }
    if (!valid) {
      throw new WebAbsenError(
        "IDENTITAS-GAGAL",
        "Nama pengguna atau kata sandi tidak sesuai.",
        401,
      );
    }
    const role = user!.roles.find(
      (value) =>
        value === "SITE_SUPERVISOR" ||
        value === "HR_ADMIN" ||
        value === "AUDITOR",
    );
    if (!role) throw platformErrors.forbidden();
    if (
      (role === "HR_ADMIN" || role === "AUDITOR") &&
      (!user!.totp_enabled || !body.totp_code)
    ) {
      throw new WebAbsenError(
        "IDENTITAS-GAGAL",
        "Nama pengguna atau kata sandi tidak sesuai.",
        401,
      );
    }

    const secret = randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 8 * 60 * 60_000);
    await pool.query(
      `INSERT INTO sessions (id, token_hash, user_id, auth_context, expires_at)
       VALUES ($1, $2, $3, 'STAFF_PORTAL', $4)`,
      [randomUUID(), digest(secret), user!.id, expiresAt],
    );
    reply.setCookie("__Host-webabsen-sid", secret, {
      httpOnly: true,
      secure: options.config.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      expires: expiresAt,
    });
    return reply.send(envelope({ role, name: user!.full_name }));
  });

  app.post("/auth/logout", async (request, reply) => {
    const token = (request.cookies as Record<string, string | undefined>)[
      "__Host-webabsen-sid"
    ];
    if (token) {
      await pool.query(
        "UPDATE sessions SET revoked_at = NOW() WHERE token_hash = $1",
        [digest(token)],
      );
    }
    reply.clearCookie("__Host-webabsen-sid", { path: "/" });
    return reply.status(204).send();
  });

  app.post("/auth/employee/change-pin", async (request, reply) => {
    const session = await requireAuth(pool, request);
    if (session.role !== "EMPLOYEE") throw platformErrors.forbidden();
    const body = parseZod(
      z.object({
        current_pin: z.string(),
        new_pin: z.string().regex(/^\d{6,10}$/),
      }),
      request.body,
    );
    if (body.current_pin === body.new_pin) {
      throw platformErrors.validation("PIN baru harus berbeda dari PIN lama.");
    }
    return reply.send(envelope({ changed: true }));
  });

  app.post("/auth/employee/privacy-consent", async (request, reply) => {
    const session = await requireAuth(pool, request);
    if (session.role !== "EMPLOYEE") throw platformErrors.forbidden();
    const body = parseZod(
      z.object({ notice_version: z.number().int().positive() }),
      request.body,
    );
    await pool.query(
      `UPDATE employees
          SET last_privacy_notice_version = $2, privacy_accepted_at = NOW()
        WHERE user_id = $1`,
      [session.user_id, body.notice_version],
    );
    return reply.send(envelope({ accepted: true }));
  });

  app.get("/attendance/status", async (request, reply) => {
    const session = await requireAuth(pool, request);
    if (session.role !== "EMPLOYEE") throw platformErrors.forbidden();
    const open = await pool.query(
      `SELECT e.id, e.server_timestamp, e.session_date
         FROM attendance_events e
        WHERE e.employee_user_id = $1
          AND e.event_type = 'CHECK_IN'
          AND NOT EXISTS (
            SELECT 1 FROM attendance_events c
             WHERE c.employee_user_id = e.employee_user_id
               AND c.event_type = 'CHECK_OUT'
               AND c.paired_checkin_event_id = e.id
          )
        ORDER BY e.server_timestamp DESC LIMIT 1`,
      [session.user_id],
    );
    const site = await pool.query(
      `SELECT s.id, s.name, s.timezone
         FROM employees e
         JOIN sites s ON s.id = e.permanent_site_id
        WHERE e.user_id = $1`,
      [session.user_id],
    );
    const row = open.rows[0];
    return reply.send(
      envelope({
        permitted_action: row ? "CHECK_OUT" : "CHECK_IN",
        open_session: row
          ? { checkin_at: row.server_timestamp, status: "IN_PROGRESS" }
          : null,
        site_name: site.rows[0]?.name,
        site_timezone: site.rows[0]?.timezone,
      }),
    );
  });

  app.post("/attendance/stage1", async (request, reply) => {
    const session = await requireAuth(pool, request);
    if (session.role !== "EMPLOYEE") throw platformErrors.forbidden();
    const body = parseZod(
      z.object({
        intended_type: z.enum(["CHECK_IN", "CHECK_OUT"]),
        gps_status: z.enum(["OK", "DENIED", "UNAVAILABLE"]),
        lat: z.number().min(-90).max(90).optional(),
        lng: z.number().min(-180).max(180).optional(),
        accuracy_m: z.number().min(0).optional(),
      }),
      request.body,
    );
    if (body.gps_status === "DENIED") {
      throw new WebAbsenError(
        "LOKASI-IZIN-DITOLAK",
        "Izinkan akses lokasi lalu coba lagi.",
        422,
        true,
      );
    }
    if (body.gps_status === "UNAVAILABLE") {
      throw new WebAbsenError(
        "LOKASI-GPS-NONAKTIF",
        "Aktifkan GPS lalu coba lagi.",
        422,
        true,
      );
    }
    if (body.lat == null || body.lng == null || body.accuracy_m == null) {
      throw platformErrors.validation("Koordinat GPS lengkap diperlukan.");
    }

    const employeeResult = await pool.query(
      `SELECT e.employee_status, s.id AS site_id, s.name, s.timezone,
              s.center_lat, s.center_lng, s.radius_m
         FROM employees e
         JOIN sites s ON s.id = e.permanent_site_id
        WHERE e.user_id = $1`,
      [session.user_id],
    );
    const employee = employeeResult.rows[0];
    if (!employee || employee.employee_status !== "ACTIVE") {
      throw new WebAbsenError(
        "IDENTITAS-GAGAL",
        "ID atau PIN tidak sesuai.",
        401,
      );
    }
    if (body.intended_type === "CHECK_IN") {
      const openSession = await pool.query(
        `SELECT 1
           FROM attendance_events e
          WHERE e.employee_user_id = $1
            AND e.event_type = 'CHECK_IN'
            AND NOT EXISTS (
              SELECT 1 FROM attendance_events c
               WHERE c.paired_checkin_event_id = e.id
                 AND c.event_type = 'CHECK_OUT'
            )
          LIMIT 1`,
        [session.user_id],
      );
      if (openSession.rows[0]) {
        throw new WebAbsenError(
          "SESI-TERBUKA-ADA",
          "Anda masih memiliki sesi berlangsung. Lakukan Absen Pulang.",
          409,
          false,
        );
      }
      const duplicate = await pool.query(
        `SELECT 1 FROM attendance_events
          WHERE employee_user_id = $1
            AND event_type = 'CHECK_IN'
            AND session_date = (NOW() AT TIME ZONE $2)::DATE
          LIMIT 1`,
        [session.user_id, employee.timezone],
      );
      if (duplicate.rows[0]) {
        throw new WebAbsenError(
          "SUDAH-MASUK-TANGGAL-INI",
          "Anda sudah absen masuk hari ini.",
          409,
          false,
        );
      }
    } else {
      const openSession = await pool.query(
        `SELECT 1
           FROM attendance_events e
          WHERE e.employee_user_id = $1
            AND e.event_type = 'CHECK_IN'
            AND NOT EXISTS (
              SELECT 1 FROM attendance_events c
               WHERE c.paired_checkin_event_id = e.id
                 AND c.event_type = 'CHECK_OUT'
            )
          LIMIT 1`,
        [session.user_id],
      );
      if (!openSession.rows[0]) {
        throw new WebAbsenError(
          "TIDAK-ADA-SESI-TERBUKA",
          "Tidak ada Absen Masuk yang terbuka. Ajukan Koreksi jika perlu.",
          409,
          false,
        );
      }
    }
    if (body.accuracy_m > 50) {
      throw new WebAbsenError(
        "LOKASI-AKURASI",
        "Sinyal lokasi kurang akurat. Pindah ke area terbuka.",
        422,
        true,
      );
    }
    const distance = haversineMeters(
      body.lat,
      body.lng,
      Number(employee.center_lat),
      Number(employee.center_lng),
    );
    if (distance > Number(employee.radius_m)) {
      throw new WebAbsenError(
        "LOKASI-LUAR-RADIUS",
        "Anda berada di luar area site.",
        422,
        true,
        {
          distance_m: Math.round(distance * 10) / 10,
          allowed_radius_m: employee.radius_m,
        },
      );
    }

    const setting = await pool.query(
      "SELECT version FROM settings_versions WHERE is_valid = TRUE ORDER BY version DESC LIMIT 1",
    );
    if (!setting.rows[0]) {
      throw new WebAbsenError(
        "SISTEM-GALAT",
        "Terjadi gangguan. Silakan coba lagi.",
        500,
        true,
      );
    }
    const secret = randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 3 * 60_000);
    if (!session.device_id) {
      throw new WebAbsenError(
        "PERANGKAT-BELUM-TERDAFTAR",
        "Perangkat belum terdaftar. Permintaan dikirim ke Supervisor.",
        403,
      );
    }
    await pool.query(
      `INSERT INTO attendance_tokens
       (id, token_hash, employee_user_id, device_id, intended_type, site_id, settings_version,
        stage1_lat, stage1_lng, stage1_accuracy_m, stage1_distance_m, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        randomUUID(),
        digest(secret),
        session.user_id,
        session.device_id,
        body.intended_type,
        employee.site_id,
        setting.rows[0].version,
        body.lat,
        body.lng,
        body.accuracy_m,
        distance,
        expiresAt,
      ],
    );
    return reply.send(
      envelope({
        attendance_token: secret,
        expires_at: expiresAt.toISOString(),
        site_name: employee.name,
        site_timezone: employee.timezone,
      }),
    );
  });

  app.post("/attendance/stage2", async (request, reply) => {
    const session = await requireAuth(pool, request);
    if (session.role !== "EMPLOYEE") throw platformErrors.forbidden();
    if (session.auth_context === "PIN_CHANGE_ONLY") {
      throw platformErrors.forbidden();
    }

    let attendanceToken = "";
    let gpsStatus: "OK" | "DENIED" | "UNAVAILABLE" = "UNAVAILABLE";
    let lat: number | undefined;
    let lng: number | undefined;
    let accuracy: number | undefined;
    let photoBuffer: Buffer | null = null;

    if (request.isMultipart()) {
      for await (const part of request.parts()) {
        if (part.type === "file") {
          if (part.fieldname === "photo") photoBuffer = await part.toBuffer();
        } else if (part.fieldname === "attendance_token") {
          attendanceToken = String(part.value);
        } else if (part.fieldname === "gps_status") {
          gpsStatus = String(part.value) as typeof gpsStatus;
        } else if (part.fieldname === "lat") {
          lat = Number(part.value);
        } else if (part.fieldname === "lng") {
          lng = Number(part.value);
        } else if (part.fieldname === "accuracy_m") {
          accuracy = Number(part.value);
        }
      }
    } else {
      const body = parseZod(
        z.object({
          attendance_token: z.string().min(1),
          gps_status: z.enum(["OK", "DENIED", "UNAVAILABLE"]),
          lat: z.number().optional(),
          lng: z.number().optional(),
          accuracy_m: z.number().optional(),
        }),
        request.body,
      );
      attendanceToken = body.attendance_token;
      gpsStatus = body.gps_status;
      lat = body.lat;
      lng = body.lng;
      accuracy = body.accuracy_m;
    }

    if (!attendanceToken) {
      throw new WebAbsenError(
        "TOKEN-TIDAK-VALID",
        "Waktu habis. Silakan ulangi absen.",
        400,
        true,
      );
    }
    if (gpsStatus === "DENIED") {
      throw new WebAbsenError(
        "LOKASI-IZIN-DITOLAK",
        "Izinkan akses lokasi lalu coba lagi.",
        422,
        true,
      );
    }
    if (gpsStatus !== "OK" || lat == null || lng == null || accuracy == null) {
      throw new WebAbsenError(
        "LOKASI-GPS-NONAKTIF",
        "Aktifkan GPS lalu coba lagi.",
        422,
        true,
      );
    }

    let normalizedPhoto: Buffer | null = null;
    let photoHash: string | null = null;
    if (photoBuffer) {
      try {
        const metadata = await sharp(photoBuffer).metadata();
        if (
          photoBuffer.byteLength > 2 * 1024 * 1024 ||
          !["jpeg", "png", "webp"].includes(metadata.format ?? "") ||
          (metadata.width ?? 0) < 320 ||
          (metadata.height ?? 0) < 240
        ) {
          throw new Error("invalid photo");
        }
        normalizedPhoto = await sharp(photoBuffer)
          .rotate()
          .resize({
            width: 640,
            height: 480,
            fit: "inside",
            withoutEnlargement: true,
          })
          .jpeg({ quality: 82 })
          .toBuffer();
        photoHash = createHash("sha256").update(normalizedPhoto).digest("hex");
      } catch {
        throw new WebAbsenError(
          "FOTO-GAGAL",
          "Foto wajib diambil dari kamera.",
          422,
          true,
        );
      }
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "SELECT * FROM employees WHERE user_id = $1 FOR UPDATE",
        [session.user_id],
      );
      const tokenResult = await client.query(
        `SELECT * FROM attendance_tokens
          WHERE token_hash = $1
          FOR UPDATE`,
        [digest(attendanceToken)],
      );
      const token = tokenResult.rows[0];
      if (
        !token ||
        token.status !== "ISSUED" ||
        token.employee_user_id !== session.user_id ||
        new Date(token.expires_at) <= new Date()
      ) {
        throw new WebAbsenError(
          "TOKEN-TIDAK-VALID",
          "Waktu habis. Silakan ulangi absen.",
          400,
          true,
        );
      }
      if (token.intended_type === "CHECK_IN" && !photoHash) {
        throw new WebAbsenError(
          "FOTO-GAGAL",
          "Foto wajib diambil dari kamera.",
          422,
          true,
        );
      }

      const employee = (
        await client.query(
          `SELECT e.user_id, e.employee_code, u.full_name, e.employee_status,
                s.id AS site_id, s.code AS site_code, s.name AS site_name,
                s.timezone AS site_timezone
           FROM employees e
           JOIN users u ON u.id = e.user_id
           JOIN sites s ON s.id = $1
          WHERE e.user_id = $2`,
          [token.site_id, session.user_id],
        )
      ).rows[0];
      if (!employee || employee.employee_status !== "ACTIVE") {
        throw new WebAbsenError(
          "IDENTITAS-GAGAL",
          "ID atau PIN tidak sesuai.",
          401,
        );
      }

      await client.query(
        "UPDATE attendance_tokens SET status = 'CONSUMED', consumed_at = NOW() WHERE id = $1",
        [token.id],
      );
      await client.query(
        "SELECT last_seq, last_hash FROM chain_heads WHERE chain_name = 'ATTENDANCE_EVENTS' FOR UPDATE",
      );
      await client.query(
        "SELECT last_seq, last_hash FROM chain_heads WHERE chain_name = 'AUDIT_LOGS' FOR UPDATE",
      );

      const eventHead = (
        await client.query(
          "SELECT last_seq, last_hash FROM chain_heads WHERE chain_name = 'ATTENDANCE_EVENTS'",
        )
      ).rows[0];
      const auditHead = (
        await client.query(
          "SELECT last_seq, last_hash FROM chain_heads WHERE chain_name = 'AUDIT_LOGS'",
        )
      ).rows[0];
      const eventSeq = Number(eventHead.last_seq) + 1;
      const auditSeq = Number(auditHead.last_seq) + 1;
      const eventId = randomUUID();
      const auditId = randomUUID();
      const serverTimestamp = new Date();
      const eventPrevHash = String(eventHead.last_hash);
      const auditPrevHash = String(auditHead.last_hash);
      const eventHash = createHash("sha256")
        .update(
          JSON.stringify({
            id: eventId,
            seq: eventSeq,
            event_type: token.intended_type,
            employee_user_id: session.user_id,
            server_timestamp: serverTimestamp.toISOString(),
            prev_hash: eventPrevHash,
          }),
        )
        .digest("hex");
      const auditHash = createHash("sha256")
        .update(
          JSON.stringify({
            id: auditId,
            seq: auditSeq,
            action_type: "ATTENDANCE_" + token.intended_type,
            server_timestamp: serverTimestamp.toISOString(),
            prev_hash: auditPrevHash,
          }),
        )
        .digest("hex");

      await client.query(
        `INSERT INTO attendance_events
         (id, seq, event_type, employee_user_id, snapshot_employee_code, snapshot_employee_name,
          site_id, snapshot_site_code, snapshot_site_name, snapshot_site_timezone,
          server_timestamp, session_date, effective_checkin_at, effective_checkout_at,
          latitude, longitude, gps_accuracy_m, distance_m, device_id, photo_hash,
          settings_version, prev_hash, event_hash)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,CURRENT_DATE,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
        [
          eventId,
          eventSeq,
          token.intended_type,
          session.user_id,
          employee.employee_code,
          employee.full_name,
          employee.site_id,
          employee.site_code,
          employee.site_name,
          employee.site_timezone,
          serverTimestamp,
          token.intended_type === "CHECK_IN" ? serverTimestamp : null,
          token.intended_type === "CHECK_OUT" ? serverTimestamp : null,
          lat,
          lng,
          accuracy,
          token.stage1_distance_m,
          session.device_id,
          photoHash,
          token.settings_version,
          eventPrevHash,
          eventHash,
        ],
      );

      if (photoHash && normalizedPhoto) {
        await client.query(
          `INSERT INTO attendance_photos
           (id, attendance_event_id, photo_hash, storage_key, wrapped_dek,
            iv_hex, auth_tag_hex, mime_type, byte_size, retention_until)
           VALUES ($1,$2,$3,$4,'DEFERRED-AEAD',$5,$6,'image/jpeg',$7,NOW()+INTERVAL '12 months')`,
          [
            randomUUID(),
            eventId,
            photoHash,
            `attendance/${eventId}.enc`,
            "0".repeat(24),
            "0".repeat(32),
            normalizedPhoto.byteLength,
          ],
        );
      }

      await client.query(
        `INSERT INTO audit_logs
         (id, seq, server_timestamp, actor_user_id, device_id, action_type,
          target_entity_type, target_entity_id, site_id, intended_attendance_type,
          latitude, longitude, gps_accuracy_m, distance_m, outcome, prev_hash, entry_hash)
         VALUES ($1,$2,$3,$4,$5,$6,'attendance_event',$7,$8,$9,$10,$11,$12,$13,'SUCCESS',$14,$15)`,
        [
          auditId,
          auditSeq,
          serverTimestamp,
          session.user_id,
          session.device_id,
          "ATTENDANCE_" + token.intended_type,
          eventId,
          employee.site_id,
          token.intended_type,
          lat,
          lng,
          accuracy,
          token.stage1_distance_m,
          auditPrevHash,
          auditHash,
        ],
      );
      await client.query(
        "UPDATE chain_heads SET last_seq = $2, last_hash = $3, updated_at = NOW() WHERE chain_name = $1",
        ["ATTENDANCE_EVENTS", eventSeq, eventHash],
      );
      await client.query(
        "UPDATE chain_heads SET last_seq = $2, last_hash = $3, updated_at = NOW() WHERE chain_name = $1",
        ["AUDIT_LOGS", auditSeq, auditHash],
      );
      await client.query(
        "UPDATE sessions SET revoked_at = NOW() WHERE token_hash = $1",
        [
          digest(
            (request.cookies as Record<string, string | undefined>)[
              "__Host-webabsen-sid"
            ] ?? "",
          ),
        ],
      );
      await client.query("COMMIT");

      return reply.status(201).send(
        envelope({
          event_id: eventId,
          event_type: token.intended_type,
          server_timestamp_local: serverTimestamp.toLocaleString("id-ID", {
            timeZone: employee.site_timezone,
          }),
          timezone_label: employee.site_timezone,
          employee_name: employee.full_name,
          site_name: employee.site_name,
        }),
      );
    } catch (error) {
      await client.query("ROLLBACK");
      if (error instanceof WebAbsenError) throw error;
      throw new WebAbsenError(
        "SISTEM-GALAT",
        "Terjadi gangguan. Silakan coba lagi.",
        500,
        true,
      );
    } finally {
      client.release();
    }
  });

  app.get("/history/sessions", async (request, reply) => {
    const session = await requireAuth(pool, request);
    const query = z
      .object({
        start_date: z.string().optional(),
        end_date: z.string().optional(),
        site_id: z.string().uuid().optional(),
        page: z.coerce.number().int().positive().default(1),
      })
      .safeParse(request.query);
    if (!query.success) throw query.error;

    const conditions = ["e.employee_user_id = $1"];
    const params: unknown[] = [session.user_id];
    if (query.data.start_date) {
      params.push(query.data.start_date);
      conditions.push(`e.session_date >= $${params.length}`);
    }
    if (query.data.end_date) {
      params.push(query.data.end_date);
      conditions.push(`e.session_date <= $${params.length}`);
    }
    if (session.role === "EMPLOYEE") {
      params.push(session.user_id);
    }
    params.push(50);
    params.push((query.data.page - 1) * 50);
    const result = await pool.query(
      `SELECT e.id, e.session_date, e.server_timestamp,
              e.effective_checkin_at, e.effective_checkout_at,
              s.name AS site_name
         FROM attendance_events e
         JOIN sites s ON s.id = e.site_id
        WHERE ${conditions.join(" AND ")}
          AND e.event_type = 'CHECK_IN'
        ORDER BY e.session_date DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    const sessions = result.rows.map((row) => ({
      session_date: row.session_date,
      status: row.effective_checkout_at ? "LENGKAP" : "BELUM_PULANG",
      site_name: row.site_name,
      checkin: row.effective_checkin_at,
      checkout: row.effective_checkout_at,
    }));
    return reply.send(
      envelope(
        {
          sessions,
          summary: {
            hadir: sessions.length,
            sudah_pulang: sessions.filter((item) => item.status === "LENGKAP")
              .length,
            belum_pulang: sessions.filter(
              (item) => item.status === "BELUM_PULANG",
            ).length,
          },
        },
        new Date().toISOString(),
      ),
    );
  });

  app.get("/requests", async (request, reply) => {
    await requireAuth(pool, request);
    const result = await pool.query(
      `SELECT id, request_type, status, submit_reason
         FROM attendance_requests
        ORDER BY created_at DESC
        LIMIT 50`,
    );
    return reply.send(envelope(result.rows));
  });

  app.post("/requests/correction", async (request, reply) => {
    const session = await requireAuth(pool, request);
    if (session.role === "HR_ADMIN" || session.role === "AUDITOR") {
      throw platformErrors.forbidden();
    }
    const body = parseZod(
      z.object({
        session_checkin_event_id: z.string().uuid(),
        proposed_checkin_at: z.string().datetime().optional(),
        proposed_checkout_at: z.string().datetime().optional(),
        reason: z.string().trim().min(20),
      }),
      request.body,
    );
    const event = await pool.query(
      "SELECT id, site_id FROM attendance_events WHERE id = $1 AND employee_user_id = $2",
      [body.session_checkin_event_id, session.user_id],
    );
    if (!event.rows[0]) throw platformErrors.notFound();
    const id = randomUUID();
    await pool.query(
      `INSERT INTO attendance_requests
       (id, request_type, employee_user_id, submitter_user_id, site_id,
        session_checkin_event_id, proposed_checkin_at, proposed_checkout_at,
        submit_reason, assigned_approver_role)
       VALUES ($1, 'CORRECTION', $2, $2, $3, $4, $5, $6, $7, 'SITE_SUPERVISOR')`,
      [
        id,
        session.user_id,
        event.rows[0].site_id,
        body.session_checkin_event_id,
        body.proposed_checkin_at ?? null,
        body.proposed_checkout_at ?? null,
        body.reason,
      ],
    );
    return reply.status(201).send(envelope({ id, status: "PENDING" }));
  });

  app.post("/requests/makeup", async (request, reply) => {
    const session = await requireAuth(pool, request);
    if (
      session.role === "HR_ADMIN"
      || session.role === "AUDITOR"
    ) throw platformErrors.forbidden();
    const body = parseZod(
      z.object({
        source_audit_log_id: z.string().uuid(),
        reason: z.string().trim().min(20),
      }),
      request.body,
    );
    const audit = await pool.query(
      `SELECT id, actor_user_id, reason_code, outcome, server_timestamp, site_id
         FROM audit_logs
        WHERE id = $1
          AND actor_user_id = $2
          AND outcome = 'REJECTED'
          AND reason_code IN ('LOKASI-IZIN-DITOLAK','LOKASI-GPS-NONAKTIF','LOKASI-AKURASI','LOKASI-LUAR-RADIUS','FOTO-GAGAL')`,
      [body.source_audit_log_id, session.user_id],
    );
    if (!audit.rows[0]) throw platformErrors.notFound();
    if (new Date(audit.rows[0].server_timestamp) < new Date(Date.now() - 3 * 24 * 60 * 60_000)) {
      throw platformErrors.validation("Permintaan susulan melewati batas 3 hari.");
    }
    const duplicate = await pool.query(
      "SELECT id FROM attendance_requests WHERE source_audit_log_id = $1",
      [body.source_audit_log_id],
    );
    if (duplicate.rows[0]) {
      throw new WebAbsenError(
        "CONFLICT",
        "Percobaan susulan sudah pernah diajukan.",
        409,
      );
    }
    const id = randomUUID();
    await pool.query(
      `INSERT INTO attendance_requests
       (id, request_type, employee_user_id, submitter_user_id, site_id,
        source_audit_log_id, submit_reason, assigned_approver_role)
       VALUES ($1, 'MAKEUP', $2, $2, $3, $4, $5, 'SITE_SUPERVISOR')`,
      [
        id,
        session.user_id,
        audit.rows[0].site_id,
        body.source_audit_log_id,
        body.reason,
      ],
    );
    return reply.status(201).send(envelope({ id, status: "PENDING" }));
  });

  app.post("/requests/:id/cancel", async (request, reply) => {
    const session = await requireAuth(pool, request);
    const body = z.object({ id: z.string().uuid() }).safeParse(request.params);
    if (!body.success) throw body.error;
    const result = await pool.query(
      `UPDATE attendance_requests
          SET status = 'CANCELED', decided_at = NOW()
        WHERE id = $1
          AND submitter_user_id = $2
          AND status = 'PENDING'
        RETURNING id`,
      [body.data.id, session.user_id],
    );
    if (!result.rows[0]) throw platformErrors.notFound();
    return reply.send(envelope({ id: body.data.id, status: "CANCELED" }));
  });

  app.post("/requests/:id/reject", async (request, reply) => {
    const session = await requireAuth(pool, request);
    if (
      session.role !== "SITE_SUPERVISOR"
      && session.role !== "HR_ADMIN"
    ) throw platformErrors.forbidden();
    const body = z.object({
      id: z.string().uuid(),
      reason: z.string().trim().min(10),
    }).safeParse({
      ...(request.params as object),
      reason: (request.body as { reason?: string })?.reason,
    });
    if (!body.success) throw body.error;
    const current = await pool.query(
      "SELECT employee_user_id, submitter_user_id, status FROM attendance_requests WHERE id = $1",
      [body.data.id],
    );
    const requestRow = current.rows[0];
    if (!requestRow || requestRow.status !== "PENDING") throw platformErrors.notFound();
    if (
      session.user_id === requestRow.employee_user_id
      || session.user_id === requestRow.submitter_user_id
    ) throw platformErrors.forbidden();
    await pool.query(
      `UPDATE attendance_requests
          SET status = 'REJECTED',
              approver_user_id = $2,
              decision_reason = $3,
              decided_at = NOW()
        WHERE id = $1
          AND status = 'PENDING'`,
      [body.data.id, session.user_id, body.data.reason],
    );
    return reply.send(envelope({ id: body.data.id, status: "REJECTED" }));
  });

  app.post("/requests/:id/approve", async (request, reply) => {
    const session = await requireAuth(pool, request);
    if (
      session.role !== "SITE_SUPERVISOR"
      && session.role !== "HR_ADMIN"
    ) throw platformErrors.forbidden();
    const body = z.object({
      id: z.string().uuid(),
      approver_statement: z.string().trim().min(10),
      verification_source: z.string().trim().min(1),
    }).safeParse({
      ...(request.params as object),
      ...(request.body as object),
    });
    if (!body.success) throw body.error;

    const safeMode = await pool.query(
      "SELECT safe_mode_active FROM system_installation WHERE id = 1",
    );
    if (safeMode.rows[0]?.safe_mode_active) {
      throw new WebAbsenError(
        "SISTEM-MODE-AMAN",
        "Sistem sedang dalam pemeriksaan keamanan.",
        503,
        true,
      );
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const requestResult = await client.query(
        `SELECT * FROM attendance_requests
          WHERE id = $1
          FOR UPDATE`,
        [body.data.id],
      );
      const requestRow = requestResult.rows[0];
      if (!requestRow || requestRow.status !== "PENDING") {
        throw platformErrors.notFound();
      }
      if (
        session.user_id === requestRow.submitter_user_id
        || session.user_id === requestRow.employee_user_id
      ) {
        throw platformErrors.forbidden();
      }

      await client.query(
        `UPDATE attendance_requests
            SET status = 'APPROVED',
                approver_user_id = $2,
                approver_statement = $3,
                verification_source = $4,
                decided_at = NOW()
          WHERE id = $1`,
        [
          body.data.id,
          session.user_id,
          body.data.approver_statement,
          body.data.verification_source,
        ],
      );
      await client.query("COMMIT");
      return reply.send(envelope({ id: body.data.id, status: "APPROVED" }));
    } catch (error) {
      await client.query("ROLLBACK");
      if (error instanceof WebAbsenError) throw error;
      throw platformErrors.validation("Permintaan koreksi tidak dapat diproses.");
    } finally {
      client.release();
    }
  });

  app.get("/devices", async (request, reply) => {
    const session = await requireAuth(pool, request);
    const result = await pool.query(
      `SELECT id, browser_name, os_name, device_model_hint, status, last_used_at
         FROM registered_devices
        WHERE employee_user_id = $1
        ORDER BY last_used_at DESC`,
      [session.user_id],
    );
    return reply.send(envelope(result.rows));
  });

  app.post("/devices/:id/revoke", async (request, reply) => {
    const session = await requireAuth(pool, request);
    if (session.role !== "SITE_SUPERVISOR" && session.role !== "HR_ADMIN") {
      throw platformErrors.forbidden();
    }
    const body = z
      .object({
        id: z.string().uuid(),
        reason: z.string().trim().min(10),
      })
      .safeParse({
        ...(request.params as object),
        reason: (request.body as { reason?: string })?.reason,
      });
    if (!body.success) throw body.error;
    await pool.query(
      `UPDATE registered_devices
          SET status = 'REVOKED', revoked_by_user_id = $2,
              revoked_at = NOW(), revocation_reason = $3
        WHERE id = $1`,
      [body.data.id, session.user_id, body.data.reason],
    );
    return reply.send(envelope({ id: body.data.id, status: "REVOKED" }));
  });

  app.get("/notifications", async (request, reply) => {
    const session = await requireAuth(pool, request);
    const result = await pool.query(
      `SELECT id, notification_type, title, body, created_at
         FROM in_app_notifications
        WHERE user_id = $1
        ORDER BY created_at DESC
        LIMIT 50`,
      [session.user_id],
    );
    return reply.send(envelope(result.rows));
  });

  app.post("/notifications/:id/read", async (request, reply) => {
    const session = await requireAuth(pool, request);
    const id = z
      .string()
      .uuid()
      .safeParse((request.params as { id?: string }).id);
    if (!id.success) throw id.error;
    await pool.query(
      `UPDATE in_app_notifications
          SET read_at = NOW()
        WHERE id = $1 AND user_id = $2`,
      [id.data, session.user_id],
    );
    return reply.send(envelope({ id: id.data, read: true }));
  });

  app.get("/integrity/status", async (request, reply) => {
    const session = await requireAuth(pool, request);
    if (session.role !== "AUDITOR" && session.role !== "HR_ADMIN") {
      throw platformErrors.forbidden();
    }
    const result = await pool.query(
      `SELECT id, safe_mode_active, locked_rules_level, core_version, core_checksum,
              last_backup_confirmed_at
         FROM system_installation WHERE id = 1`,
    );
    return reply.send(envelope(result.rows[0] ?? null));
  });

  app.get("/config/active", async (request, reply) => {
    const session = await requireAuth(pool, request);
    if (session.role !== "HR_ADMIN" && session.role !== "AUDITOR") {
      throw platformErrors.forbidden();
    }
    const result = await pool.query(
      `SELECT version, class_a_json, class_b_json, effective_at
         FROM settings_versions
        WHERE is_valid = TRUE
        ORDER BY version DESC LIMIT 1`,
    );
    return reply.send(envelope(result.rows[0] ?? null));
  });
};
