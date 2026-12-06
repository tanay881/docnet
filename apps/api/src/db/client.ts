import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import type { ApiConfig } from "../config/config.js";
import * as schema from "./schema.js";

export function createDatabase(databaseUrl: string) {
  const pool = new Pool({
    connectionString: databaseUrl,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

  return {
    db: drizzle(pool, { schema }),
    pool,
  };
}

export function createConfiguredDatabase(config: ApiConfig) {
  return createDatabase(config.databaseUrl);
}
