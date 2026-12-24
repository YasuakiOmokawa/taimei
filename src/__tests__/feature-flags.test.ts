import { Effect, Fiber, Layer, Logger, Record } from "effect";
import { TestClock } from "effect/testing";
import { describe, expect, it, vi } from "vitest";
import { COMPANY_A } from "@/src/services/__tests__/db/seed";
import {
  FEATURE_FLAGS_BINDING,
  type FeatureFlagsEnv,
  releasedFeatures,
} from "../feature-flags";
import { TEST_FLAG_REGISTRY } from "./test-feature-flag-registry";

type Evaluate =
  FeatureFlagsEnv[typeof FEATURE_FLAGS_BINDING]["getBooleanDetails"];

const ALL_UNRELEASED = Record.map(TEST_FLAG_REGISTRY, () => false);
const FLAGS = Object.keys(TEST_FLAG_REGISTRY);

const bindingAnswering = (answer: Evaluate) => {
  const getBooleanDetails = vi.fn(answer);
  return {
    getBooleanDetails,
    env: { [FEATURE_FLAGS_BINDING]: { getBooleanDetails } },
  };
};

const recordingWarnings = () => {
  const warnings: unknown[] = [];
  const logger = Logger.make(({ logLevel, message }) => {
    if (logLevel === "Warn") {
      warnings.push(message);
    }
  });
  return { warnings, layer: Logger.layer([logger]) };
};

const evaluate = async (env: FeatureFlagsEnv) => {
  const { warnings, layer } = recordingWarnings();
  const released = await Effect.runPromise(
    releasedFeatures(TEST_FLAG_REGISTRY, env, COMPANY_A).pipe(
      Effect.provide(layer),
    ),
  );
  return { released, warnings };
};

const warningsOfEveryFlag = (failure: Readonly<Record<string, unknown>>) =>
  FLAGS.map((flag) => [
    "feature-flags: evaluation failed",
    flag,
    expect.objectContaining(failure),
  ]);

describe("フィーチャーフラグの評価", () => {
  it("registry の flag ごとに、binding が答えた真偽を返す", async () => {
    const { env } = bindingAnswering(async (flag) => ({
      value: flag === "pilot_page",
    }));
    expect(await evaluate(env)).toEqual({
      released: { example: false, pilot_page: true },
      warnings: [],
    });
  });

  it("registry が空の間は、binding を呼ばない", async () => {
    const { env, getBooleanDetails } = bindingAnswering(async () => ({
      value: true,
    }));
    const released = await Effect.runPromise(
      releasedFeatures({}, env, COMPANY_A),
    );
    expect(released).toEqual({});
    expect(getBooleanDetails).not.toHaveBeenCalled();
  });

  it("評価の context をそのまま binding に渡す", async () => {
    const { env, getBooleanDetails } = bindingAnswering(async () => ({
      value: true,
    }));
    await evaluate(env);
    expect(
      getBooleanDetails.mock.calls.map(([flag, , context]) => [flag, context]),
    ).toEqual(FLAGS.map((flag) => [flag, { companyId: COMPANY_A }]));
  });

  it("呼び出し側の既定の値は常に off で渡す (無効にした flag が on に倒れない)", async () => {
    const { env, getBooleanDetails } = bindingAnswering(async () => ({
      value: true,
    }));
    await evaluate(env);
    expect(
      getBooleanDetails.mock.calls.map(([, defaultValue]) => defaultValue),
    ).toEqual(FLAGS.map(() => false));
  });

  it("dashboard で無効にした flag は、binding が flag の側の既定の値 (on) を答えても off にし、warning を出さない", async () => {
    const { env } = bindingAnswering(async () => ({
      value: true,
      reason: "DISABLED",
    }));
    expect(await evaluate(env)).toEqual({
      released: ALL_UNRELEASED,
      warnings: [],
    });
  });

  it.each([true, false])(
    "flag が無い (FLAG_NOT_FOUND) と、返した値 (%s) によらず off にし、warning を出さない",
    async (value) => {
      const { env } = bindingAnswering(async () => ({
        value,
        errorCode: "FLAG_NOT_FOUND",
      }));
      expect(await evaluate(env)).toEqual({
        released: ALL_UNRELEASED,
        warnings: [],
      });
    },
  );

  it.each<[string, Evaluate]>([
    ["reject する", () => Promise.reject(new Error("flagship is down"))],
    [
      "同期で throw する",
      () => {
        throw new Error("flagship is down");
      },
    ],
  ])(
    "binding の呼び出しが失敗する (%s) と、off にして warning を出す",
    async (_, answer) => {
      const { env } = bindingAnswering(answer);
      expect(await evaluate(env)).toEqual({
        released: ALL_UNRELEASED,
        warnings: warningsOfEveryFlag({ cause: new Error("flagship is down") }),
      });
    },
  );

  it("binding の評価が 500 ms たっても終わらないと、off にして warning を出す (flag が何本でも、待つのは合わせて 500 ms)", async () => {
    const { env } = bindingAnswering(() => new Promise(() => {}));
    const { warnings, layer } = recordingWarnings();
    const { beforeTimeout, released } = await Effect.runPromise(
      Effect.gen(function* () {
        const evaluation = yield* Effect.forkChild(
          releasedFeatures(TEST_FLAG_REGISTRY, env, COMPANY_A),
        );
        yield* TestClock.adjust("499 millis");
        const beforeTimeout = evaluation.pollUnsafe();
        yield* TestClock.adjust("1 millis");
        return { beforeTimeout, released: yield* Fiber.join(evaluation) };
      }).pipe(Effect.provide(Layer.mergeAll(TestClock.layer(), layer))),
    );
    expect(beforeTimeout).toBeUndefined();
    expect(released).toEqual(ALL_UNRELEASED);
    expect(warnings).toEqual(warningsOfEveryFlag({ _tag: "TimeoutError" }));
  });

  it("FLAG_NOT_FOUND 以外の errorCode が返ると、off にして warning を出す", async () => {
    const { env } = bindingAnswering(async () => ({
      value: true,
      errorCode: "TYPE_MISMATCH",
    }));
    expect(await evaluate(env)).toEqual({
      released: ALL_UNRELEASED,
      warnings: warningsOfEveryFlag({ errorCode: "TYPE_MISMATCH" }),
    });
  });

  it("registry に無い名前の真偽は、型検査で落ちる", async () => {
    const { env } = bindingAnswering(async () => ({ value: true }));
    const { released } = await evaluate(env);
    // @ts-expect-error 登録していない名前
    expect(released.unregistered).toBeUndefined();
  });
});
