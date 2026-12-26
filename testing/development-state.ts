import { postgresServerAt } from "./postgres-server";

export const postgres = postgresServerAt("127.0.0.1:5433");
export const APP_DATABASE = "taimei";
export const AUTH_DATABASE = "taimei_auth";
export const WORKER_STATE = ".wrangler/development";
