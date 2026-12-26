import { Effect, Exit, Layer, Logger } from "effect";
import { TestClock } from "effect/testing";
import { expect, expectTypeOf, it } from "vitest";
import { COMPANY_A } from "@/src/services/__tests__/db/seed";
import {
  FEATURE_FLAG_REGISTRY,
  type FlagRegistry,
} from "../feature-flag-registry";
import { releasedFeatures } from "../feature-flags";
import {
  ALL_UNRELEASED,
  bindingAnswering,
  type Evaluate,
  TEST_FLAG_REGISTRY,
  TEST_FLAGS,
} from "./test-feature-flag-registry";

const recordingWarnings = () => {
  const warnings: unknown[] = [];
  const logger = Logger.make(({ logLevel, message }) => {
    if (logLevel === "Warn") {
      warnings.push(message);
    }
  });
  return { warnings, layer: Logger.layer([logger]) };
};

const warningsOfEveryFlag = (failure: object) =>
  TEST_FLAGS.map((flag) => [
    "feature-flags: evaluation failed",
    flag,
    expect.objectContaining(failure),
  ]);

const FLAGSHIP_DOWN = new Error("flagship is down");
const OFF = ALL_UNRELEASED;
const answered =
  (details: Awaited<ReturnType<Evaluate>>): Evaluate =>
  async () =>
    details;

it.each<[string, Evaluate, object, object | undefined]>([
  [
    "flag ごとに真偽を答える",
    async (flag) => ({ value: flag === "pilot_page" }),
    { example: false, pilot_page: true },
    undefined,
  ],
  [
    "dashboard で無効にした flag の側の既定の値 (on) を答える",
    answered({ value: true, reason: "DISABLED" }),
    OFF,
    undefined,
  ],
  [
    "flag が無いと答える (値は on)",
    answered({ value: true, errorCode: "FLAG_NOT_FOUND" }),
    OFF,
    undefined,
  ],
  [
    "flag が無いと答える (値は off)",
    answered({ value: false, errorCode: "FLAG_NOT_FOUND" }),
    OFF,
    undefined,
  ],
  [
    "ほかの errorCode を答える",
    answered({ value: true, errorCode: "TYPE_MISMATCH" }),
    OFF,
    { errorCode: "TYPE_MISMATCH" },
  ],
  [
    "reject する",
    () => Promise.reject(FLAGSHIP_DOWN),
    OFF,
    { cause: FLAGSHIP_DOWN },
  ],
  [
    "同期で throw する",
    () => {
      throw FLAGSHIP_DOWN;
    },
    OFF,
    { cause: FLAGSHIP_DOWN },
  ],
])(
  "binding が%s時の公開中の機能と warning (評価には事業所を companyId と targetingKey の両方で渡し、既定は off)",
  async (_, answer, released, failure) => {
    const { env, getBooleanDetails } = bindingAnswering(answer);
    const { warnings, layer } = recordingWarnings();

    expect(
      await Effect.runPromise(
        releasedFeatures(TEST_FLAG_REGISTRY, env, COMPANY_A).pipe(
          Effect.provide(layer),
        ),
      ),
    ).toEqual(released);
    expect(warnings).toEqual(failure ? warningsOfEveryFlag(failure) : []);
    expect(getBooleanDetails.mock.calls).toEqual(
      TEST_FLAGS.map((flag) => [
        flag,
        false,
        { companyId: COMPANY_A, targetingKey: COMPANY_A },
      ]),
    );
  },
);

it("registry が空の間は、binding を呼ばない", async () => {
  const { env, getBooleanDetails } = bindingAnswering(
    answered({ value: true }),
  );

  expect(await Effect.runPromise(releasedFeatures({}, env, COMPANY_A))).toEqual(
    {},
  );
  expect(getBooleanDetails).not.toHaveBeenCalled();
});

it("binding の評価が 500 ms たっても終わらないと、off にして warning を出す (flag が何本でも、待つのは合わせて 500 ms)", async () => {
  const { env } = bindingAnswering(() => new Promise(() => {}));
  const { warnings, layer } = recordingWarnings();

  const polled = await Effect.runPromise(
    Effect.gen(function* () {
      const evaluation = yield* Effect.forkChild(
        releasedFeatures(TEST_FLAG_REGISTRY, env, COMPANY_A),
      );
      yield* TestClock.adjust("499 millis");
      const beforeTimeout = evaluation.pollUnsafe();
      yield* TestClock.adjust("1 millis");
      return [beforeTimeout, evaluation.pollUnsafe()];
    }).pipe(Effect.provide(Layer.mergeAll(TestClock.layer(), layer))),
  );

  expect(polled).toEqual([undefined, Exit.succeed(OFF)]);
  expect(warnings).toEqual(warningsOfEveryFlag({ _tag: "TimeoutError" }));
});

it("本番の registry の名前は、小文字で始まる 3〜32 字の小文字・数字・下線だけ", () => {
  expect(
    Object.keys(FEATURE_FLAG_REGISTRY).filter(
      (flag) => !/^[a-z][a-z0-9_]{2,31}$/.test(flag),
    ),
  ).toEqual([]);
});

it("registry の型は、登録していない名前と、取り除く issue の番号の無い行を型検査で落とす", async () => {
  expectTypeOf<string>().not.toExtend<keyof typeof FEATURE_FLAG_REGISTRY>();
  const { env } = bindingAnswering(answered({ value: true }));
  const released = await Effect.runPromise(
    releasedFeatures(TEST_FLAG_REGISTRY, env, COMPANY_A),
  );
  // @ts-expect-error 登録していない名前
  expect(released.unregistered).toBeUndefined();
  const rows: FlagRegistry = {
    // @ts-expect-error 取り除く issue が無い
    without_issue: {},
    // @ts-expect-error 取り除く issue が番号でない
    undecided: { removedBy: "TBD" },
    // @ts-expect-error 番号に # が無い
    without_mark: { removedBy: "764" },
    // @ts-expect-error 行に書くのは取り除く issue だけ
    with_audience: { removedBy: "#764", audience: "everyone" },
  };
  expect(Object.keys(rows)).toHaveLength(4);
});
