import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";

const QA_SERVE = path.resolve(import.meta.dirname, "../qa-serve.sh");

const SUCCEEDING = "#!/usr/bin/env bash\nexit 0\n";
const NOTHING_LISTENING = "#!/usr/bin/env bash\nexit 1\n";
const APP_WITH_CHILD = `#!/usr/bin/env bash
if [ "$1 $2" = "run start" ]; then
  sleep 600 &
  echo "$!" >"$APP_STATE/child"
  echo "$$" >"$APP_STATE/leader"
  wait
fi
exit 0
`;

let dir: string | undefined;
afterEach(() => {
  if (dir !== undefined) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const isRunning = (pid: string) => {
  const { stdout } = spawnSync("ps", ["-o", "stat=", "-p", pid], {
    encoding: "utf8",
  });
  return stdout.trim() !== "" && !stdout.trim().startsWith("Z");
};

it("qa:down は、qa:serve が起こした app の process group を、子の process まで止める", async () => {
  dir = mkdtempSync(path.join(tmpdir(), "taimei-qa-serve-"));
  const bin = path.join(dir, "bin");
  const appState = path.join(dir, "app");
  mkdirSync(bin);
  mkdirSync(appState);
  for (const [name, source] of Object.entries({
    docker: SUCCEEDING,
    bunx: SUCCEEDING,
    curl: SUCCEEDING,
    lsof: NOTHING_LISTENING,
    bun: APP_WITH_CHILD,
  })) {
    writeFileSync(path.join(bin, name), source);
    chmodSync(path.join(bin, name), 0o755);
  }
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    TMPDIR: dir,
    APP_STATE: appState,
  };
  const pidOf = (name: string) =>
    readFileSync(path.join(appState, name), "utf8").trim();

  expect(spawnSync("bash", [QA_SERVE, "serve"], { env }).status).toBe(0);
  await vi.waitFor(() => {
    expect(existsSync(path.join(appState, "child"))).toBe(true);
    expect(existsSync(path.join(appState, "leader"))).toBe(true);
  });
  const [leader, child] = [pidOf("leader"), pidOf("child")];
  expect([isRunning(leader), isRunning(child)]).toEqual([true, true]);

  spawnSync("bash", [QA_SERVE, "down"], { env });

  expect([isRunning(leader), isRunning(child)]).toEqual([false, false]);
}, 60_000);
