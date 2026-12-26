import { spawn } from "node:child_process";
import { once } from "node:events";
import { startServers } from "./servers";

const started = performance.now();
const stopServers = await startServers();
console.log(
  `TIME servers ${((performance.now() - started) / 1000).toFixed(1)}s`,
);
const [code] = await once(
  spawn(
    "node_modules/.bin/playwright",
    ["test", "-c", "poc", ...process.argv.slice(2)],
    { stdio: "inherit" },
  ),
  "close",
);
stopServers();
process.exit(code ?? 1);
