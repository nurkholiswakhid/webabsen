import pg from "pg";
import type { Environment } from "./environment.ts";

const { Pool } = pg;

export function createDatabasePool(config: Environment) {
  return new Pool({
    connectionString: config.DATABASE_URL,
    max: 20,
    idleTimeoutMillis: 30_000,
  });
}
