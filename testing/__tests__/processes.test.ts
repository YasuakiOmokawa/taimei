import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, expect, it } from "vitest";
import { startProcess } from "../processes";

const directory = mkdtempSync(path.join(tmpdir(), "processes-test-"));
const logFile = path.join(directory, "sample.log");
afterAll(() => rmSync(directory, { recursive: true }));

const freePort = async () => {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, "close");
  return port;
};

const SPAWN_CHILD =
  'const child = require("node:child_process").spawn("sleep", ["60"]); console.log(child.pid);';

const answeringOn = (port: number, host: string) =>
  `${SPAWN_CHILD} require("node:http").createServer((_, response) => response.end("ok")).listen(${port}, "${host}")`;

const startNode = async (
  started: AsyncDisposableStack,
  scriptFor: (port: number) => string,
  { readyWithinMs = 5_000, interruptedAfterMs = 60_000 } = {},
) => {
  const port = await freePort();
  await startProcess(
    started,
    {
      name: "見本",
      command: ["node", "-e", scriptFor(port)],
      env: {},
      logFile,
      readyUrl: `http://127.0.0.1:${port}/`,
      readyWithinMs,
    },
    AbortSignal.timeout(interruptedAfterMs),
  );
};

const isAlive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

const pidInLog = () => Number.parseInt(readFileSync(logFile, "utf8"), 10);

it("起動した process は、答えるまで待たれ、片付けると子の process まで消える", async () => {
  const started = new AsyncDisposableStack();
  await startNode(started, (port) => answeringOn(port, "127.0.0.1"));
  const child = pidInLog();
  expect(isAlive(child)).toBe(true);

  await started.disposeAsync();

  await expect.poll(() => isAlive(child)).toBe(false);
});

it("親が先に終わっていても、片付けると子の process が消える (wrangler が落ちると workerd が残る)", async () => {
  const started = new AsyncDisposableStack();
  await expect(
    startNode(started, () => `${SPAWN_CHILD} process.exit(1)`),
  ).rejects.toThrow("起動の途中で終わった");
  const child = pidInLog();
  expect(isAlive(child)).toBe(true);

  await started.disposeAsync();

  await expect.poll(() => isAlive(child)).toBe(false);
});

it.each([
  {
    name: "答えない (wrangler dev は build に失敗しても終わらず、答えもしない)",
    script: () => 'console.error("build failed"); setInterval(() => {}, 1000)',
    options: { readyWithinMs: 500 },
    reason:
      /見本 を起動できない \(0\.5 秒待っても .* が答えない\)\nbuild failed/,
  },
  {
    name: "すぐ終わる",
    script: () => 'console.error("port in use"); process.exit(1)',
    options: {},
    reason: /見本 を起動できない \(起動の途中で終わった\)\nport in use/,
  },
  {
    name: "loopback の外で待ち受ける (試験用の認証 server は OWNER の session を作れるので LAN に開かない)",
    script: (port: number) => answeringOn(port, "0.0.0.0"),
    options: {},
    reason: /見本 を起動できない \(loopback の外で待ち受けている: \*:\d+\)/,
  },
  {
    name: "起動を待つ間に Ctrl-C を受ける",
    script: () => "setInterval(() => {}, 1000)",
    options: { interruptedAfterMs: 300 },
    reason: /見本 を起動できない \(起動の途中で止められた\)/,
  },
])(
  "$name なら、理由と出力を出して失敗する",
  async ({ script, options, reason }) => {
    await using started = new AsyncDisposableStack();
    await expect(startNode(started, script, options)).rejects.toThrow(reason);
  },
);

it("同じ port で別の process が答えていれば、起動したことにしない", async () => {
  const other = createServer((socket) =>
    socket.end("HTTP/1.1 200 OK\r\ncontent-length: 0\r\n\r\n"),
  ).listen(0, "127.0.0.1");
  await once(other, "listening");
  const { port } = other.address() as AddressInfo;
  await using started = new AsyncDisposableStack();

  await expect(
    startProcess(
      started,
      {
        name: "見本",
        command: ["node", "-e", "setInterval(() => {}, 1000)"],
        env: {},
        logFile,
        readyUrl: `http://127.0.0.1:${port}/`,
      },
      new AbortController().signal,
    ),
  ).rejects.toThrow(`port ${port} で別の process が答えた`);
  other.close();
});

it("command が無ければ、期限を待たずに失敗する", async () => {
  await using started = new AsyncDisposableStack();
  await expect(
    startProcess(
      started,
      {
        name: "見本",
        command: ["node_modules/.bin/no-such-command"],
        env: {},
        logFile,
        readyUrl: "http://127.0.0.1:1/",
      },
      new AbortController().signal,
    ),
  ).rejects.toThrow("ENOENT");
});
