import { spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { Schema } from "effect";
import { afterEach, expect, it } from "vitest";
import { SessionUnverified, Unauthenticated } from "@/src/spa-contract";

const STAGING_SMOKE = path.resolve(import.meta.dirname, "../staging-smoke.sh");

const ACCESS_CLIENT_ID = "smoke-client-id";
const ACCESS_CLIENT_SECRET = "smoke-client-secret";
const VERSION = "version-under-test";
const AUTH_URL = "https://auth.example.test";
const AUTH_LOGIN_PAGE = "https://auth.example.test/login";

type AnswerForCookie = { readonly status: number; readonly body: unknown };

const HEALTHY_AUTH_HOST: AnswerForCookie = {
  status: 401,
  body: Schema.encodeSync(Unauthenticated)(new Unauthenticated()),
};
const UNREACHABLE_AUTH_HOST: AnswerForCookie = {
  status: 503,
  body: Schema.encodeSync(SessionUnverified)(new SessionUnverified()),
};

let server: Server | undefined;
afterEach(async () => {
  const started = server;
  server = undefined;
  if (started === undefined) {
    return;
  }
  await new Promise((resolve) => started.close(resolve));
});

const serveStagingWhere = async (answerForCookie: AnswerForCookie) => {
  const listening = createServer((request, response) => {
    const hasAccessToken =
      request.headers["cf-access-client-id"] === ACCESS_CLIENT_ID &&
      request.headers["cf-access-client-secret"] === ACCESS_CLIENT_SECRET;
    if (!hasAccessToken) {
      response.writeHead(403).end();
      return;
    }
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
    if (url.pathname === "/api/teams") {
      const answer =
        request.headers.cookie === undefined
          ? HEALTHY_AUTH_HOST
          : answerForCookie;
      response
        .writeHead(answer.status, {
          "Content-Type": "application/json",
          "Taimei-Staging-Version": VERSION,
        })
        .end(JSON.stringify(answer.body));
      return;
    }
    response.writeHead(404).end();
  });
  server = listening;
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

it("staging の smoke は、捨ての Cookie つきの /api/teams が auth ホストに届いて 401 Unauthenticated なら通る", async () => {
  const base = await serveStagingWhere(HEALTHY_AUTH_HOST);

  const { status, output } = await runSmoke(base);

  expect({ status, output }).toEqual({
    status: 0,
    output: expect.stringContaining("staging smoke: OK"),
  });
});

it("staging の smoke は、auth ホストに届かず /api/teams が 503 SessionUnverified なら、auth ホストが session を確かめられなかったと出して落ちる", async () => {
  const base = await serveStagingWhere(UNREACHABLE_AUTH_HOST);

  const { status, output } = await runSmoke(base);

  expect({ status, output }).toEqual({
    status: 1,
    output: expect.stringMatching(
      /503 \{"_tag":"SessionUnverified"\}: the auth host could not verify the session/,
    ),
  });
});
