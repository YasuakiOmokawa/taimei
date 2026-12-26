import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { Schema } from "effect";
import { expect, it, onTestFinished, vi } from "vitest";
import { SessionUnverified, Unauthenticated } from "@/src/spa-contract";

const STAGING_SMOKE = path.resolve(import.meta.dirname, "../staging-smoke.sh");

const ACCESS_CLIENT_ID = "smoke-client-id";
const ACCESS_CLIENT_SECRET = "smoke-client-secret";
const VERSION = "version-under-test";
const AUTH_URL = "https://auth.example.test";
const AUTH_LOGIN_PAGE = "https://auth.example.test/login";

const PROBE_RETRIES_ON_BUSY_MACHINE_TIMEOUT = 30_000;
vi.setConfig({ testTimeout: PROBE_RETRIES_ON_BUSY_MACHINE_TIMEOUT });

type Answer = {
  readonly status: number;
  readonly body: unknown;
  readonly version?: string;
};

const HEALTHY_FLAG_BINDING: Answer = {
  status: 200,
  body: { value: false, reason: "ERROR", errorCode: "FLAG_NOT_FOUND" },
};

const HEALTHY_AUTH_HOST: Answer = {
  status: 401,
  body: Schema.encodeSync(Unauthenticated)(new Unauthenticated()),
};
const UNREACHABLE_AUTH_HOST: Answer = {
  status: 503,
  body: Schema.encodeSync(SessionUnverified)(new SessionUnverified()),
};

const BROKEN_FLAG_BINDING: Answer = {
  status: 200,
  body: { value: false, reason: "ERROR", errorCode: "GENERAL" },
};
const NO_ANSWER: Answer = { status: 404, body: null };

const flagAnswerFor = (companyId: string | null, inOrder: Answer[]) =>
  companyId ? (inOrder.shift() ?? NO_ANSWER) : { status: 400, body: null };

const serveStagingWhere = async (
  answerForCookie: Answer,
  flagAnswers: Answer[],
) => {
  const flagAnswersInOrder = [...flagAnswers];
  const listening = createServer((request, response) => {
    const hasAccessToken =
      request.headers["cf-access-client-id"] === ACCESS_CLIENT_ID &&
      request.headers["cf-access-client-secret"] === ACCESS_CLIENT_SECRET;
    if (!hasAccessToken) {
      response.writeHead(403).end();
      return;
    }
    const reply = ({ status, body, version = VERSION }: Answer) =>
      response
        .writeHead(status, {
          "Content-Type": "application/json",
          "Taimei-Staging-Version": version,
        })
        .end(JSON.stringify(body));
    const url = new URL(request.url ?? "/", "http://staging.test");
    if (url.pathname === "/auth") {
      response
        .writeHead(302, {
          Location: AUTH_LOGIN_PAGE,
          "Taimei-Staging-Version": VERSION,
        })
        .end();
      return;
    }
    if (url.pathname.startsWith("/api/testing/feature-flags/")) {
      reply(
        flagAnswerFor(url.searchParams.get("companyId"), flagAnswersInOrder),
      );
      return;
    }
    if (url.pathname === "/api/teams") {
      reply(
        request.headers.cookie === undefined
          ? HEALTHY_AUTH_HOST
          : answerForCookie,
      );
      return;
    }
    response.writeHead(404).end();
  });
  onTestFinished(() => {
    listening.close();
  });
  await new Promise<void>((resolve) =>
    listening.listen(0, "127.0.0.1", resolve),
  );
  return `http://127.0.0.1:${(listening.address() as AddressInfo).port}`;
};

const runSmoke = (base: string) =>
  new Promise<{ readonly status: number | null; readonly output: string }>(
    (resolve, reject) => {
      const child = spawn("bash", [STAGING_SMOKE, base, AUTH_URL, VERSION], {
        env: {
          ...process.env,
          ACCESS_CLIENT_ID,
          ACCESS_CLIENT_SECRET,
          NO_PROXY: "127.0.0.1",
          no_proxy: "127.0.0.1",
        },
      });
      let output = "";
      child.stdout.on("data", (chunk) => {
        output += chunk;
      });
      child.stderr.on("data", (chunk) => {
        output += chunk;
      });
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    },
  );

it.each<[string, Answer, Answer[], number, RegExp]>([
  [
    "捨ての Cookie つきの /api/teams が auth ホストに届いて 401 で、観測の route が FLAG_NOT_FOUND を返すなら通る",
    HEALTHY_AUTH_HOST,
    [HEALTHY_FLAG_BINDING],
    0,
    /staging smoke: OK/,
  ],
  [
    "auth ホストに届かず /api/teams が 503 なら、session を確かめられなかったと出して落ちる",
    UNREACHABLE_AUTH_HOST,
    [HEALTHY_FLAG_BINDING],
    1,
    /503 \{"_tag":"SessionUnverified"\}: the auth host could not verify the session/,
  ],
  [
    "観測の route が 200 を返さないなら落ちる",
    HEALTHY_AUTH_HOST,
    [{ ...HEALTHY_FLAG_BINDING, status: 500 }],
    1,
    /feature flag binding -> 500 .*expected 200 with "errorCode":"FLAG_NOT_FOUND"/,
  ],
  [
    "binding が別の errorCode を返すなら落ちる",
    HEALTHY_AUTH_HOST,
    [BROKEN_FLAG_BINDING],
    1,
    /feature flag binding -> 200 .*"errorCode":"GENERAL".*expected 200 with "errorCode":"FLAG_NOT_FOUND"/,
  ],
  [
    "前の version が観測の route を持たず 404 を返しても、新しい version の答えを待って通る",
    HEALTHY_AUTH_HOST,
    [{ ...NO_ANSWER, version: "previous" }, HEALTHY_FLAG_BINDING],
    0,
    /staging smoke: OK/,
  ],
  [
    "前の version が FLAG_NOT_FOUND を返しても、新しい version の binding が答えなければ落ちる",
    HEALTHY_AUTH_HOST,
    [{ ...HEALTHY_FLAG_BINDING, version: "previous" }, BROKEN_FLAG_BINDING],
    1,
    /feature flag binding -> 200 .*"errorCode":"GENERAL"/,
  ],
])(
  "staging の smoke は、%s",
  async (_, cookieAnswer, flagAnswers, status, message) => {
    const base = await serveStagingWhere(cookieAnswer, flagAnswers);

    expect(await runSmoke(base)).toEqual({
      status,
      output: expect.stringMatching(message),
    });
  },
);
