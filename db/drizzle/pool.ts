import { AsyncLocalStorage } from "node:async_hooks";
import { Pool, type PoolConfig } from "pg";

const WORKERS_CONCURRENT_CONNECTION_LIMIT = 6;
const CONNECTIONS_LEFT_FOR_SERVICE_BINDING = 1;
const REQUEST_POOL_MAX =
  WORKERS_CONCURRENT_CONNECTION_LIMIT - CONNECTIONS_LEFT_FOR_SERVICE_BINDING;

const newPool = (config: PoolConfig) =>
  new Pool(config).on("error", (error) =>
    // oxlint-disable-next-line taimei/report-through-report-error -- 切れた idle の接続は Pool が作り直すので、失敗として報告しない
    console.error("pg の idle の接続が切れた", error),
  );

const requestPoolStore = new AsyncLocalStorage<Pool>();
const runsOnWorkerd = globalThis.navigator?.userAgent === "Cloudflare-Workers";
const databaseUrl = process.env.DATABASE_URL;
const databaseUrlPool =
  databaseUrl && !runsOnWorkerd
    ? newPool({ connectionString: databaseUrl })
    : undefined;

export const currentPool = () => {
  const pool = requestPoolStore.getStore() ?? databaseUrlPool;
  if (!pool) {
    throw new Error(
      "runWithRequestPool の Pool も DATABASE_URL の Pool も無い",
    );
  }
  return pool;
};

export const runWithRequestPool = <T>(
  connectionString: string,
  waitUntil: (promise: Promise<unknown>) => void,
  fn: () => Promise<T>,
) => {
  const pool = newPool({ connectionString, max: REQUEST_POOL_MAX });
  const result = requestPoolStore.run(pool, fn);
  const end = () => pool.end();
  waitUntil(result.then(end, end));
  return result;
};
