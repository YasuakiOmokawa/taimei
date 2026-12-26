import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { closeSync, openSync, readFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";

type Startable = {
  readonly name: string;
  readonly command: readonly [string, ...string[]];
  readonly env: Readonly<Record<string, string>>;
  readonly logFile: string;
  readonly readyUrl: string;
  readonly readyWithinMs?: number;
};

const responds = (url: string) =>
  fetch(url, { redirect: "manual", signal: AbortSignal.timeout(2_000) }).then(
    ({ ok }) => ok,
    () => false,
  );

const isRunning = ({ exitCode, signalCode }: ChildProcess) =>
  exitCode === null && signalCode === null;

const killGroupOf = async (child: ChildProcess) => {
  if (child.pid === undefined) {
    return;
  }
  const exited = isRunning(child) ? once(child, "exit") : undefined;
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch (groupIsGone) {
    if (exited !== undefined) {
      throw groupIsGone;
    }
  }
  await exited;
};

const addressesOutsideLoopback = (group: number) =>
  execFileSync(
    "lsof",
    ["-nP", "-a", "-g", String(group), "-iTCP", "-sTCP:LISTEN", "-Fn"],
    { encoding: "utf8" },
  )
    .split("\n")
    .filter((line) => line.startsWith("n"))
    .map((line) => line.slice(1))
    .filter((address) => !/^(127\.0\.0\.1|\[::1\]):/.test(address));

const failureOf = async (
  child: ChildProcess,
  { readyUrl, readyWithinMs = 30_000 }: Startable,
  interrupted: AbortSignal,
) => {
  const deadline = Date.now() + readyWithinMs;
  while (isRunning(child)) {
    if (interrupted.aborted) {
      return "起動の途中で止められた";
    }
    if (await responds(readyUrl)) {
      const exposed = addressesOutsideLoopback(child.pid ?? 0);
      return exposed.length === 0
        ? undefined
        : `loopback の外で待ち受けている: ${exposed.join(" ")}`;
    }
    if (Date.now() > deadline) {
      return `${readyWithinMs / 1_000} 秒待っても ${readyUrl} が答えない`;
    }
    await setTimeout(50);
  }
  return "起動の途中で終わった";
};

export const startProcess = async (
  started: AsyncDisposableStack,
  startable: Startable,
  interrupted: AbortSignal,
) => {
  const [file, ...args] = startable.command;
  const log = openSync(startable.logFile, "w");
  const child = spawn(file, args, {
    env: { ...process.env, ...startable.env },
    stdio: ["ignore", log, log],
    detached: true,
  });
  closeSync(log);
  started.defer(() => killGroupOf(child));
  await once(child, "spawn");
  const failure = await failureOf(child, startable, interrupted);
  if (failure !== undefined) {
    throw new Error(
      `${startable.name} を起動できない (${failure})\n${readFileSync(startable.logFile, "utf8")}`,
    );
  }
  return async () => {
    if (isRunning(child)) {
      await once(child, "exit");
    }
    return `${startable.name} が終わった`;
  };
};
