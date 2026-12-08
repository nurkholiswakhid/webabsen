import { readFile } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";
import { loadEnvironment } from "../src/modules/infra/environment.ts";

const { Client } = pg;
const { MIGRATOR_DATABASE_URL } = loadEnvironment();
if (!MIGRATOR_DATABASE_URL) {
  throw new Error(
    "MIGRATOR_DATABASE_URL is required to validate the database schema.",
  );
}

const client = new Client({ connectionString: MIGRATOR_DATABASE_URL });
await client.connect();

try {
  const checks = await readFile(
    join(process.cwd(), "tests", "integration", "database-schema.sql"),
    "utf8",
  );
  await client.query(checks);
  console.info("Database schema integrity checks passed.");
} finally {
  await client.end();
}
