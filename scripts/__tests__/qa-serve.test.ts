import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import { stubCommands } from "./stub-commands";

const QA_SERVE = path.resolve(import.meta.dirname, "../qa-serve.sh");

const SUCCEEDING = "exit 0";
const NOTHING_LISTENING = "exit 1";
const APP_WITH_CHILD = `if [ "$1 $2" = "run start" ]; then
  sleep 600 &
  echo "$!" >"$STATE_DIR/child"
  echo "$$" >"$STATE_DIR/leader"
  wait
fi`;

const STUB_DOCKER = `state="$STATE_DIR"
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
fi`;

const LISTENING_ON_3000 = `[ -n "$QA_STUB_LISTENER" ] && [ "$*" != "\${*/3000/}" ] || exit 1
echo "$QA_STUB_LISTENER"`;

const isRunning = (pid: string) => {
  const { stdout } = spawnSync("ps", ["-o", "stat=", "-p", pid], {
    encoding: "utf8",
  });
  return stdout.trim() !== "" && !stdout.trim().startsWith("Z");
};

const sandboxWith = (stubs: Record<string, string>) => {
  const { dir, PATH } = stubCommands(stubs);
  const env = { ...process.env, PATH, TMPDIR: dir, STATE_DIR: dir };
  const linesOf = (file: string) =>
    existsSync(path.join(dir, file))
      ? readFileSync(path.join(dir, file), "utf8")
          .split("\n")
          .filter((line) => line !== "")
      : [];
  const run = (command: "serve" | "down", extra: NodeJS.ProcessEnv = {}) =>
    spawnSync("bash", [QA_SERVE, command], { env: { ...env, ...extra } });
  return { run, linesOf };
};

it("qa:down は、qa:serve が起こした app の process group を、子の process まで止める", async () => {
  const { run, linesOf } = sandboxWith({
    docker: SUCCEEDING,
    bunx: SUCCEEDING,
    curl: SUCCEEDING,
    lsof: NOTHING_LISTENING,
    bun: APP_WITH_CHILD,
  });
  const running = () =>
    [...linesOf("leader"), ...linesOf("child")].map(isRunning);

  expect(run("serve").status).toBe(0);
  await vi.waitFor(() => expect(running()).toEqual([true, true]));
  run("down");

  expect(running()).toEqual([false, false]);
}, 60_000);

const failingMigrationStubs = {
  docker: STUB_DOCKER,
  bunx: '[ "$1 $2" != "drizzle-kit migrate" ]',
  lsof: LISTENING_ON_3000,
  curl: SUCCEEDING,
  bun: SUCCEEDING,
  pkill: SUCCEEDING,
  nohup: SUCCEEDING,
};

it.each([
  ["migrate が落ちる", failingMigrationStubs],
  [
    "PG が応答しない",
    {
      ...failingMigrationStubs,
      docker: `[ "$1" != exec ] || exit 1\n${STUB_DOCKER}`,
      sleep: SUCCEEDING,
    },
  ],
])(
  "serve は、%s時、それまでに起こした PG の container と auth の compose を止め、0 以外で終わる",
  (_, stubs) => {
    const { run, linesOf } = sandboxWith(stubs);

    const result = run("serve");

    expect({
      failed: result.status !== 0,
      startedPg: linesOf("calls").includes("run postgres:16.8-alpine3.21"),
      startedAuth: linesOf("calls").includes("compose --wait"),
      containers: linesOf("containers"),
      compose: linesOf("compose"),
    }).toEqual({
      failed: true,
      startedPg: true,
      startedAuth: true,
      containers: [],
      compose: [],
    });
  },
  60_000,
);

it("down は、serve が起こしていない port 3000 の listener の process を止めない", () => {
  const { run } = sandboxWith(failingMigrationStubs);
  const listener = spawn("sleep", ["600"], { detached: true });
  onTestFinished(() => {
    listener.kill();
  });

  run("down", { QA_STUB_LISTENER: String(listener.pid) });

  expect(isRunning(String(listener.pid))).toBe(true);
}, 60_000);
