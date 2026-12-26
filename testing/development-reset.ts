import { rmSync } from "node:fs";
import {
  APP_DATABASE,
  AUTH_DATABASE,
  postgres,
  WORKER_STATE,
} from "./development-state";
import { requireUnused } from "./ports";
import { DEVELOPMENT_ENVIRONMENT } from "./start";

await requireUnused(DEVELOPMENT_ENVIRONMENT.AUTH_CONSUMER_ORIGIN);
await postgres.dropIfExists(APP_DATABASE);
await postgres.dropIfExists(AUTH_DATABASE);
rmSync(WORKER_STATE, { recursive: true, force: true });
console.log("開発の DB とフィーチャーフラグを空にした");
