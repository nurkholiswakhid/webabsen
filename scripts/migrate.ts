import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import pg from "pg";
import { loadEnvironment } from "../src/modules/infra/environment.ts";

const { Client } = pg;
const LOCKED_RULES_LEVEL = 1;
const migrationDirectory = join(process.cwd(), "migrations");
const { MIGRATOR_DATABASE_URL } = loadEnvironment();

if (!MIGRATOR_DATABASE_URL) {
  throw new Error("MIGRATOR_DATABASE_URL is required to run migrations.");
}

const client = new Client({ connectionString: MIGRATOR_DATABASE_URL });
await client.connect();

try {
  await client.query("SELECT pg_advisory_lock(8100, 1)");
  await client.query(`
    CREATE TABLE IF NOT EXISTS public.schema_migrations (
      version TEXT PRIMARY KEY,
      checksum CHAR(64) NOT NULL CHECK (checksum ~ '^[0-9a-f]{64}$'),
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const { rows: installationRows } = await client.query<{ installed: boolean }>(
    "SELECT to_regclass('public.system_installation') IS NOT NULL AS installed",
  );
  if (installationRows[0]?.installed) {
    const { rows } = await client.query<{ locked_rules_level: number }>(
      "SELECT locked_rules_level FROM public.system_installation WHERE id = 1",
    );
    if ((rows[0]?.locked_rules_level ?? 0) > LOCKED_RULES_LEVEL) {
      throw new Error(
        "Migration rejected: this binary's locked rules level is below the installed level.",
      );
    }
  }

  const files = (await readdir(migrationDirectory))
    .filter((file) => /^\d+_[a-z0-9_]+\.sql$/.test(file))
    .sort();

  for (const file of files) {
    const version = basename(file, ".sql");
    const sql = await readFile(join(migrationDirectory, file), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    const { rows } = await client.query<{ checksum: string }>(
      "SELECT checksum FROM public.schema_migrations WHERE version = $1",
      [version],
    );

    if (rows[0]) {
      if (rows[0].checksum.trim() !== checksum) {
        throw new Error(
          `Applied migration ${version} has changed; add a new forward migration instead.`,
        );
      }
      continue;
    }

    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query(
        "INSERT INTO public.schema_migrations (version, checksum) VALUES ($1, $2)",
        [version, checksum],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
    console.info(`Applied database migration ${version}.`);
  }
} finally {
  await client.query("SELECT pg_advisory_unlock(8100, 1)");
  await client.end();
}
