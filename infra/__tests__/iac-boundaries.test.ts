import { describe, expect, it } from "vitest";
import { gitGrepLines } from "./git-grep";

describe("staging と本番の差は表の値だけに現れる", () => {
  it("定義は stage の名前で分岐しない", () => {
    expect(
      gitGrepLines('"(staging|production)"', "infra/alchemy.run.ts"),
    ).toEqual([]);
  });

  it("infra は本番の値を写さず wrangler.jsonc から導く", () => {
    expect(
      gitGrepLines(
        'app\\.taimei-code\\.com|auth\\.taimei-code\\.com|src/worker\\.ts|"taimei-auth"',
        "infra",
        ":!infra/__tests__",
      ),
    ).toEqual([]);
  });
});

describe("deploy は定義を通る", () => {
  it("bundle の出力先と script の旧名 (staging だけの bundle) が残らない", () => {
    expect(
      gitGrepLines(
        "staging-bundle|STAGING_BUNDLE_ENTRY|build-staging-bundle",
        ".",
        ":!infra/__tests__/iac-boundaries.test.ts",
      ),
    ).toEqual([]);
  });
});
