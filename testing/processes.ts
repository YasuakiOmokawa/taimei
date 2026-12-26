import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { closeSync, openSync, readFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";

type Startable = {
  readonly name: string;
  readonly command: readonly [string, ...string[]];
  readonly env: Readonly<Record<string, string>>;
  readonly logFile?: string;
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

const listeningAddressesOf = (group: number) => {
  const { stdout, error } = spawnSync(
    "lsof",
    ["-nP", "-a", "-g", String(group), "-iTCP", "-sTCP:LISTEN", "-Fn"],
    { encoding: "utf8" },
  );
  if (error !== undefined) {
    throw error;
  }
  return stdout
    .split("\n")
    .filter((line) => line.startsWith("n"))
    .map((line) => line.slice(1));
};

const listeningProblemOf = (child: ChildProcess, readyUrl: string) => {
  const addresses = listeningAddressesOf(child.pid ?? 0);
  const { port } = new URL(readyUrl);
  if (!addresses.some((address) => address.endsWith(`:${port}`))) {
    return `port ${port} で別の process が答えた`;
  }
  const exposed = addresses.filter(
    (address) => !/^(127\.0\.0\.1|\[::1\]):/.test(address),
  );
  return exposed.length === 0
    ? undefined
    : `loopback の外で待ち受けている: ${exposed.join(" ")}`;
};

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
      return listeningProblemOf(child, readyUrl);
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
  const { logFile } = startable;
  const log = logFile === undefined ? "inherit" : openSync(logFile, "w");
  const child = spawn(file, args, {
    env: { ...process.env, ...startable.env },
    stdio: ["ignore", log, log],
    detached: true,
  });
  if (typeof log === "number") {
    closeSync(log);
  }
  started.defer(() => killGroupOf(child));
  await once(child, "spawn");
  const failure = await failureOf(child, startable, interrupted);
  if (failure !== undefined) {
    const output =
      logFile === undefined ? "" : `\n${readFileSync(logFile, "utf8")}`;
    throw new Error(`${startable.name} を起動できない (${failure})${output}`);
  }
  return async () => {
    if (isRunning(child)) {
      await once(child, "exit");
    }
    return `${startable.name} が終わった`;
  };
};
