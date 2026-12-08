import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { z } from "zod";

const hexKey = (length: number) =>
  z
    .string()
    .regex(/^[\da-f]+$/i)
    .refine((value) => value.length >= length && value.length % 2 === 0);

const environmentFields = {
  NODE_ENV: z.enum(["development", "test", "production"]),
  APP_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_PUBLIC_ORIGIN: z.string().url(),
  DATABASE_URL: z.string().url(),
  MIGRATOR_DATABASE_URL: z.string().url().optional(),
  COMPLIANCE_TEST_DATABASE_URL: z.string().url(),
  AUTH_HASH_PEPPER: hexKey(64),
  PHOTO_KEK: hexKey(64).refine((value) => value.length === 64),
  TOTP_KEK: hexKey(64).refine((value) => value.length === 64),
  CHECKPOINT_HMAC_KEY: hexKey(64),
  PHOTO_STORAGE_DRIVER: z.enum(["local", "s3"]),
  PHOTO_LOCAL_DIR: z.string().min(1).optional(),
  CHECKPOINT_STORAGE_DRIVER: z.enum(["local", "s3"]),
  CHECKPOINT_LOCAL_DIR: z.string().min(1).optional(),
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().min(1).optional(),
  S3_BUCKET: z.string().min(1).optional(),
  S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535),
  SMTP_SECURE: z.enum(["true", "false"]).transform((value) => value === "true"),
  SMTP_USER: z.string().min(1),
  SMTP_PASS: z.string().min(1),
  SMTP_FROM: z.string().email(),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(1),
};

const environmentSchema = z
  .object(environmentFields)
  .strict()
  .superRefine((config, context) => {
    const origin = new URL(config.APP_PUBLIC_ORIGIN);
    if (config.NODE_ENV === "production" && origin.protocol !== "https:") {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["APP_PUBLIC_ORIGIN"],
        message: "Production public origin must use HTTPS.",
      });
    }

    if (config.PHOTO_STORAGE_DRIVER === "local" && !config.PHOTO_LOCAL_DIR) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["PHOTO_LOCAL_DIR"],
        message:
          "PHOTO_LOCAL_DIR is required when PHOTO_STORAGE_DRIVER is local.",
      });
    }

    if (
      config.CHECKPOINT_STORAGE_DRIVER === "local" &&
      !config.CHECKPOINT_LOCAL_DIR
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["CHECKPOINT_LOCAL_DIR"],
        message:
          "CHECKPOINT_LOCAL_DIR is required when CHECKPOINT_STORAGE_DRIVER is local.",
      });
    }

    if (
      config.PHOTO_STORAGE_DRIVER === "s3" ||
      config.CHECKPOINT_STORAGE_DRIVER === "s3"
    ) {
      for (const key of [
        "S3_ENDPOINT",
        "S3_REGION",
        "S3_BUCKET",
        "S3_ACCESS_KEY_ID",
        "S3_SECRET_ACCESS_KEY",
      ] as const) {
        if (!config[key]) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${key} is required when an S3 storage driver is selected.`,
          });
        }
      }
    }
  });

const allowedEnvironmentKeys = new Set(Object.keys(environmentFields));

export type Environment = z.output<typeof environmentSchema>;

export function parseEnvironment(
  input: Record<string, string | undefined>,
): Environment {
  return environmentSchema.parse(input);
}

export function loadEnvironment(): Environment {
  const envFilePath = resolve(process.cwd(), ".env");
  const fileEnvironment = existsSync(envFilePath)
    ? parseEnv(readFileSync(envFilePath, "utf8"))
    : {};

  const unexpectedApplicationKeys = Object.keys(process.env).filter(
    (key) => key.startsWith("APP_") && !allowedEnvironmentKeys.has(key),
  );
  if (unexpectedApplicationKeys.length > 0) {
    throw new Error(
      `Unknown application environment keys: ${unexpectedApplicationKeys.join(", ")}`,
    );
  }

  const processEnvironment = Object.fromEntries(
    [...allowedEnvironmentKeys]
      .filter((key) => process.env[key] !== undefined)
      .map((key) => [key, process.env[key]]),
  );

  return parseEnvironment({ ...fileEnvironment, ...processEnvironment });
}
