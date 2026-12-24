import { describe, expect, expectTypeOf, it } from "vitest";
import {
  FEATURE_FLAG_REGISTRY,
  type FlagRegistry,
} from "../feature-flag-registry";
import { TEST_FLAG_REGISTRY } from "./test-feature-flag-registry";

const FLAG_NAME = /^[a-z][a-z0-9_]{2,31}$/;

const misnamedFlagsOf = (registry: FlagRegistry) =>
  Object.keys(registry).filter((flag) => !FLAG_NAME.test(flag));

describe("フィーチャーフラグの registry", () => {
  it.each([
    ["本番", FEATURE_FLAG_REGISTRY],
    ["試験", TEST_FLAG_REGISTRY],
  ])(
    "%s の registry の名前は、小文字で始まる 3〜32 字の小文字・数字・下線だけ",
    (_, registry) => {
      expect(misnamedFlagsOf(registry)).toEqual([]);
    },
  );

  it("名前の規則に合わない行を見つける", () => {
    const row = { removedBy: "#764" } as const;
    const misnamed = {
      ab: row,
      Effect_ui: row,
      "effect-ui": row,
      "1st_page": row,
      _page: row,
      ["a".repeat(33)]: row,
    };
    expect(
      misnamedFlagsOf({ abc: row, ...misnamed, ["a".repeat(32)]: row }),
    ).toEqual(Object.keys(misnamed));
  });

  it("本番の registry の型は登録した名前だけを持つ (FlagRegistry の型を付けて書くと、どの名前も型検査を通る)", () => {
    expectTypeOf<string>().not.toExtend<keyof typeof FEATURE_FLAG_REGISTRY>();
  });

  it("取り除く issue の番号を書かない行は、型検査で落ちる", () => {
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
});
