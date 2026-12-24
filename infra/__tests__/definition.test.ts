import { inspect } from "node:util";
import { evalStack } from "alchemy/EvalStack";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { expectedWorkerSettings, STAGES } from "../stages";

const IMPORTING_THE_DEFINITION_ON_CI_TAKES_ABOUT_5_SECONDS_TIMEOUT_MS = 30_000;

it(
  "IaC の定義は、alchemy の CLI と同じく import できる (optional と書かれた peer が欠けると、deploy の時まで気づかない)",
  async () => {
    const definition = await import("../alchemy.run");
    expect(definition.default).toBeDefined();
  },
  IMPORTING_THE_DEFINITION_ON_CI_TAKES_ABOUT_5_SECONDS_TIMEOUT_MS,
);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const ATTACHED_AFTER_EVALUATION = ["assets", "secret_text"];

describe.each([
  ["staging", "taimei-staging"],
  ["production", "taimei"],
] as const)(
  "%s の定義を評価すると",
  { timeout: IMPORTING_THE_DEFINITION_ON_CI_TAKES_ABOUT_5_SECONDS_TIMEOUT_MS },
  (stage, appName) => {
    const evaluated = async () => {
      vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "0123456789abcdef0123456789abcdef");
      vi.stubEnv("CLOUDFLARE_API_TOKEN", "unused");
      vi.stubGlobal("fetch", () => {
        throw new Error("定義の評価は Cloudflare に問い合わせない");
      });
      const { default: definition } = await import("../alchemy.run");
      const { resources, bindings } = await Effect.runPromise(
        // @ts-expect-error evalStack の型は、評価だけでは使わない service (State など) も要ると言う
        evalStack(definition, (stack) => Effect.succeed(stack), { stage }),
      );
      return {
        resources: Object.entries(resources),
        workerBindings: (bindings.App ?? []).flatMap(
          ({ data }) => data.bindings,
        ),
      };
    };

    it("Worker の binding は、drift の検出が期待する表と同じ", async () => {
      const { workerBindings } = await evaluated();
      const expected = expectedWorkerSettings(STAGES[stage]).bindings.filter(
        ({ type }) => !ATTACHED_AFTER_EVALUATION.includes(type),
      );
      expect(workerBindings).toHaveLength(expected.length);
      expect(workerBindings).toEqual(
        expect.arrayContaining(
          expected.map((binding) => expect.objectContaining(binding)),
        ),
      );
    });

    it(`Flagship の資源は app ${appName} だけで、binding がその app を指す (flag を定義に足すと、dashboard での切り替えが drift になる)。定義から外しても app は消えない (消すと、dashboard で作った flag とルールも消える)`, async () => {
      const { resources, workerBindings } = await evaluated();
      expect(
        resources
          .filter(([, { Type }]) => Type.startsWith("Cloudflare.Flagship."))
          .map(([id, { Type, Props, RemovalPolicy }]) => ({
            id,
            Type,
            Props,
            RemovalPolicy,
          })),
      ).toEqual([
        {
          id: "FeatureFlags",
          Type: "Cloudflare.Flagship.App",
          Props: { name: appName },
          RemovalPolicy: "retain",
        },
      ]);
      expect(
        workerBindings
          .filter(({ type }) => type === "flagship")
          .map(({ appId }) => inspect(appId)),
      ).toEqual(["FeatureFlags.appId"]);
    });
  },
);
