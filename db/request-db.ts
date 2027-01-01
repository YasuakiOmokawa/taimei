import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./drizzle/schema";
import type { UnscopedDb } from "./scoped";

const WORKERS_CONCURRENT_CONNECTION_LIMIT = 6;
const CONNECTIONS_LEFT_FOR_SERVICE_BINDING = 1;
const REQUEST_POOL_MAX =
  WORKERS_CONCURRENT_CONNECTION_LIMIT - CONNECTIONS_LEFT_FOR_SERVICE_BINDING;

export const withRequestDb = <T>(
  connectionString: string,
  waitUntil: (promise: Promise<unknown>) => void,
  use: (db: UnscopedDb) => Promise<T>,
) => {
  const pool = new Pool({ connectionString, max: REQUEST_POOL_MAX }).on(
    "error",
    (error) => console.error("pg の idle の接続が切れた", error),
  );
  const result = use(drizzle(pool, { schema }));
  const end = () => pool.end();
  waitUntil(result.then(end, end));
  return result;
};
