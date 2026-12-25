import { describe, expect, it } from "vitest";
import { PROJECTS, TYPECHECK_TIMEOUT, typecheck } from "./typecheck-fixture";

const probeUnwrapping = (step: string) => ({
  "probe.ts": `import { Effect } from "effect";

export const result = Effect.succeed(Effect.exit(Effect.succeed(1))).pipe(
  ${step},
);
`,
});

describe("Effect の言語サービスの勧めと型検査", () => {
  for (const project of PROJECTS) {
    it(
      `${project} の型検査は、勧めから外れた書き方 (中身をそのまま返す flatMap) を含む file を、終了コード 0 以外で落とし、勧めの規則の名前を出す`,
      () => {
        const { status, stdout } = typecheck(
          project,
          probeUnwrapping("Effect.flatMap((exit) => exit)"),
        );

        expect(status).not.toBe(0);
        expect(stdout).toContain("effect(flatMapIdentityToFlatten)");
      },
      TYPECHECK_TIMEOUT,
    );

    it(
      `${project} の型検査は、勧めのとおりに書いた同じ内容の file を、終了コード 0 で通し、何も出さない`,
      () => {
        expect(typecheck(project, probeUnwrapping("Effect.flatten"))).toEqual({
          status: 0,
          stdout: "",
        });
      },
      TYPECHECK_TIMEOUT,
    );
  }
});
