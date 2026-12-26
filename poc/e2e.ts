import { spawn } from "node:child_process";
import { once } from "node:events";
import { startServers } from "./servers";

const PLAYWRIGHT = "node_modules/.bin/playwright";

const exitCodeOf = async (args: readonly string[]) => {
  const [code] = await once(
    spawn(PLAYWRIGHT, args, { stdio: "inherit" }),
    "close",
  );
  return Number(code ?? 1);
};

const [stopServers, installed] = await Promise.all([
  startServers(),
  exitCodeOf(["install", "chromium-headless-shell"]),
]);
const code =
  installed ||
  (await exitCodeOf(["test", "-c", "poc", ...process.argv.slice(2)]));
stopServers();
process.exit(code);
