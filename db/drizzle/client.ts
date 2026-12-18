import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { currentPool } from "./pool";
import * as schema from "./schema";

class RoutingPool extends Pool {
  override query = ((...args: Parameters<Pool["query"]>) =>
    currentPool().query(...args)) as Pool["query"];
  override connect = ((...args: Parameters<Pool["connect"]>) =>
    currentPool().connect(...args)) as Pool["connect"];
}

export const db = drizzle(new RoutingPool(), { schema });
