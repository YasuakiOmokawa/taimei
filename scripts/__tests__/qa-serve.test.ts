import { spawn, spawnSync } from "node:child_process";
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

const STUB_DOCKER = `#!/usr/bin/env bash
state="$QA_STUB_STATE"
echo "$1 \${*: -1}" >>"$state/calls"
if [ "$1" = run ]; then
  shift
  while [ $# -gt 0 ]; do
    if [ "$1" = --name ]; then echo "$2" >>"$state/containers"; shift; fi
    shift
  done
  exit 0
fi
if [ "$1" = rm ] || [ "$1" = stop ]; then
  touch "$state/containers"
  for name in "$@"; do
    grep -vx -- "$name" "$state/containers" >"$state/containers.next" || true
    mv "$state/containers.next" "$state/containers"
  done
  exit 0
fi
if [ "$1" = compose ]; then
  cat >/dev/null
  case " $* " in
  *" up "*) echo up >"$state/compose" ;;
  *" down "*) rm -f "$state/compose" ;;
  esac
  exit 0
fi
exit 0
`;

const STUB_FAILING_MIGRATE = `#!/usr/bin/env bash
[ "$1 $2" = "drizzle-kit migrate" ] && exit 1
exit 0
`;

const STUB_NOTHING_LISTENING = `#!/usr/bin/env bash
if [ -n "$QA_STUB_LISTENER" ] && [ "$*" != "\${*/3000/}" ]; then
  echo "$QA_STUB_LISTENER"
  exit 0
fi
exit 1
`;

const qaServeStubs = () => {
  dir = mkdtempSync(path.join(tmpdir(), "taimei-qa-serve-"));
  const bin = path.join(dir, "bin");
  const state = path.join(dir, "state");
  const tmp = path.join(dir, "tmp");
  for (const created of [bin, state, tmp]) {
    mkdirSync(created);
  }
  const stubs: Record<string, string> = {
    docker: STUB_DOCKER,
    bunx: STUB_FAILING_MIGRATE,
    lsof: STUB_NOTHING_LISTENING,
    curl: SUCCEEDING,
    bun: SUCCEEDING,
    pkill: SUCCEEDING,
    nohup: SUCCEEDING,
  };
  for (const [name, source] of Object.entries(stubs)) {
    writeFileSync(path.join(bin, name), source);
    chmodSync(path.join(bin, name), 0o755);
  }
  const env = (extra: NodeJS.ProcessEnv = {}) => ({
    ...process.env,
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    TMPDIR: tmp,
    QA_STUB_STATE: state,
    ...extra,
  });
  const linesOf = (file: string) =>
    existsSync(path.join(state, file))
      ? readFileSync(path.join(state, file), "utf8")
          .split("\n")
          .filter((line) => line !== "")
      : [];
  return { env, linesOf };
};

describe("qa:serve が途中で落ちた時と、起こしていない process", () => {
  it("serve の migrate が落ちると、それまでに起こした PG の container と auth の compose を止め、0 以外で終わる", () => {
    const stubs = qaServeStubs();
    const result = spawnSync("bash", [QA_SERVE, "serve"], { env: stubs.env() });

    expect({
      failed: result.status !== 0,
      startedPg: stubs
        .linesOf("calls")
        .includes("run postgres:16.8-alpine3.21"),
      startedAuth: stubs.linesOf("calls").includes("compose --wait"),
      containers: stubs.linesOf("containers"),
      compose: stubs.linesOf("compose"),
    }).toEqual({
      failed: true,
      startedPg: true,
      startedAuth: true,
      containers: [],
      compose: [],
    });
  }, 60_000);

  it("down は、serve が起こしていない port 3000 の listener の process を止めない", () => {
    const stubs = qaServeStubs();
    const listener = spawn("sleep", ["600"], { detached: true });
    const pid = listener.pid;
    if (pid === undefined) {
      throw new Error("port 3000 の listener の代わりの process を起こせない");
    }
    try {
      spawnSync("bash", [QA_SERVE, "down"], {
        env: stubs.env({ QA_STUB_LISTENER: String(pid) }),
      });

      expect(isRunning(String(pid))).toBe(true);
    } finally {
      listener.kill();
    }
  }, 60_000);
});
