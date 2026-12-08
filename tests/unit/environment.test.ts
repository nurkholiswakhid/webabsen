import { describe, expect, it } from "vitest";
import { parseEnvironment } from "../../src/modules/infra/environment.ts";

const validEnvironment = {
  NODE_ENV: "test",
  APP_PORT: "3001",
  APP_PUBLIC_ORIGIN: "http://localhost:5173",
  DATABASE_URL: "postgresql://app_user:local@localhost:5432/webabsen",
  COMPLIANCE_TEST_DATABASE_URL:
    "postgresql://compliance_test:local@localhost:5432/webabsen_compliance",
  AUTH_HASH_PEPPER: "a".repeat(64),
  PHOTO_KEK: "b".repeat(64),
  TOTP_KEK: "c".repeat(64),
  CHECKPOINT_HMAC_KEY: "d".repeat(64),
  PHOTO_STORAGE_DRIVER: "local",
  PHOTO_LOCAL_DIR: "./.local/photos",
  CHECKPOINT_STORAGE_DRIVER: "local",
  CHECKPOINT_LOCAL_DIR: "./.local/checkpoints",
  SMTP_HOST: "127.0.0.1",
  SMTP_PORT: "1025",
  SMTP_SECURE: "false",
  SMTP_USER: "local",
  SMTP_PASS: "local",
  SMTP_FROM: "webabsen@example.test",
};

describe("environment configuration", () => {
  it("parses known settings and applies safe development defaults", () => {
    const config = parseEnvironment(validEnvironment);

    expect(config.APP_PORT).toBe(3001);
    expect(config.LOG_LEVEL).toBe("info");
    expect(config.TRUST_PROXY_HOPS).toBe(1);
    expect(config.SMTP_SECURE).toBe(false);
  });

  it("rejects unknown and business-setting keys", () => {
    expect(() =>
      parseEnvironment({ ...validEnvironment, RADIUS: "200" }),
    ).toThrow();
    expect(() =>
      parseEnvironment({ ...validEnvironment, APP_UNRECOGNIZED: "1" }),
    ).toThrow();
  });

  it("requires HTTPS for production and valid cryptographic keys", () => {
    expect(() =>
      parseEnvironment({ ...validEnvironment, NODE_ENV: "production" }),
    ).toThrow();
    expect(() =>
      parseEnvironment({ ...validEnvironment, PHOTO_KEK: "not-a-key" }),
    ).toThrow();
  });

  it("requires storage credentials for the selected driver", () => {
    expect(() =>
      parseEnvironment({
        ...validEnvironment,
        PHOTO_STORAGE_DRIVER: "s3",
        PHOTO_LOCAL_DIR: undefined,
      }),
    ).toThrow();
  });
});
