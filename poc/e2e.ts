import { spawn } from "node:child_process";
import { once } from "node:events";
import { startServers } from "./servers";

const started = performance.now();
const { env, stop } = await startServers();
console.log(
  `TIME servers ${((performance.now() - started) / 1000).toFixed(1)}s`,
);
const [code] = await once(
  spawn(
    "node_modules/.bin/playwright",
    ["test", "-c", "poc", ...process.argv.slice(2)],
    { stdio: "inherit", env: { ...process.env, ...env } },
  ),
  "close",
);
await stop();
process.exit(code ?? 1);
