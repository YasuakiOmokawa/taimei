import type { CompanyId } from "@taimei-code/auth-client/consumer-api";
import { Schema } from "effect";
import { HttpApi } from "effect/http-api";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  COMPANY_A,
  COMPANY_B,
  seedAssignment,
  seedSkill,
  seedTeam,
} from "@/src/services/__tests__/db/seed";
import { withRollbackDb } from "@/src/services/__tests__/db/test-db";
import { Me, SpaApi } from "@/src/spa-contract";
import { createApp, type Env } from "../app";
import { SessionVerdict } from "../auth";
import { sessionAnswerOf } from "./fake-auth-host";
import { testEnv } from "./test-env";
import {
  ALL_UNRELEASED,
  bindingAnswering,
  type Evaluate,
  TEST_FLAGS,
} from "./test-feature-flag-registry";

vi.mock("../feature-flag-registry", async () => ({
  FEATURE_FLAG_REGISTRY: (await import("./test-feature-flag-registry"))
    .TEST_FLAG_REGISTRY,
}));
vi.mock("@/db/drizzle/client", async () => ({
  db: (await import("@/src/services/__tests__/db/test-db")).dbInRollback,
}));

const ORIGIN = "http://app.example";

const releasingPilotPageToCompanyA: Evaluate = async (flag, _, context) => ({
  value: flag === "pilot_page" && context.companyId === COMPANY_A,
});

const envAnswering = (answer: Evaluate) => {
  const { env, getBooleanDetails } = bindingAnswering(answer);
  return { env: testEnv(env), getBooleanDetails };
};

const signedInTo = (companyId: CompanyId) =>
  SessionVerdict.SignedIn({ answer: sessionAnswerOf(companyId) });

const send = (
  env: Env,
  session: SessionVerdict,
  method: string,
  path: string,
  body?: unknown,
) =>
  createApp(async () => session).request(
    `${ORIGIN}${path}`,
    {
      method,
      headers: { Origin: ORIGIN, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    env,
  );

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/me の公開中の機能", () => {
  it.each([
    [
      "ルールに載った事業所には、載せた flag だけ true を返す",
      COMPANY_A,
      { example: false, pilot_page: true },
    ],
    [
      "ルールに載っていない事業所には、全ての flag に false を返す",
      COMPANY_B,
      ALL_UNRELEASED,
    ],
  ])("%s", async (_, companyId, releasedFeatures) => {
    const { env } = envAnswering(releasingPilotPageToCompanyA);

    const response = await send(env, signedInTo(companyId), "GET", "/api/me");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      userId: "u_1",
      name: "山田 花子",
      canManage: true,
      releasedFeatures,
    });
  });

  it("評価に失敗しても 200 で全て false を返し、flag ごとの warning を失敗の原因と一緒に console.warn に出し、console.log には出さない", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const { env } = envAnswering(() =>
      Promise.reject(new Error("flagship is down")),
    );

    const response = await send(env, signedInTo(COMPANY_A), "GET", "/api/me");

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      releasedFeatures: ALL_UNRELEASED,
    });
    expect(warn.mock.calls).toEqual(
      TEST_FLAGS.map((flag) => [
        expect.stringMatching(new RegExp(`"${flag}".*flagship is down`)),
      ]),
    );
    expect(log).not.toHaveBeenCalled();
  });

  it("未ログインは 401 で、binding を呼ばない", async () => {
    const { env, getBooleanDetails } = envAnswering(
      releasingPilotPageToCompanyA,
    );

    const response = await send(
      env,
      SessionVerdict.NotSignedIn(),
      "GET",
      "/api/me",
    );

    expect(response.status).toBe(401);
    expect(getBooleanDetails).not.toHaveBeenCalled();
  });
});

const endpointsOtherThanMe: { method: string; path: string }[] = [];
HttpApi.reflect(SpaApi, {
  onGroup: () => {},
  onEndpoint: ({ endpoint: { method, path } }) => {
    if (path !== "/api/me") {
      endpointsOtherThanMe.push({ method, path });
    }
  },
});

describe("公開中の機能の評価", () => {
  it.each(endpointsOtherThanMe)(
    "$method $path は成功する要求でも binding を呼ばない",
    ({ method, path }) =>
      withRollbackDb(async (tx) => {
        const teamId = await seedTeam(tx, COMPANY_A, "開発");
        const skillId = await seedSkill(tx, COMPANY_A, teamId, "設計");
        await seedAssignment(tx, COMPANY_A, teamId, "u_1");
        const { env, getBooleanDetails } = envAnswering(
          releasingPilotPageToCompanyA,
        );

        const response = await send(
          env,
          signedInTo(COMPANY_A),
          method,
          path
            .replace(":teamId", teamId)
            .replace(":skillId", skillId)
            .replace(":userId", "u_1"),
          method === "GET" || method === "DELETE"
            ? undefined
            : {
                name: "営業",
                levels: [{ skillId, level: 1, wantsToLearn: false }],
              },
        );

        expect(response.status).toBe(200);
        expect(getBooleanDetails).not.toHaveBeenCalled();
      }),
  );
});

describe("契約の Me", () => {
  it.each([
    ["releasedFeatures の欄が無い (欄を足す前の版の server)", {}],
    [
      "flag の欄が欠けた releasedFeatures (flag を登録する前の版の server)",
      { releasedFeatures: {} },
    ],
  ])("%s 応答を decode できる", (_, released) => {
    const me = {
      userId: "u_1",
      name: "山田 花子",
      canManage: true,
      ...released,
    };

    expect(Schema.decodeSync(Me)(me)).toEqual(me);
  });
});
