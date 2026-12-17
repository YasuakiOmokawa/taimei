import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

it("IaC の定義は、alchemy の CLI と同じく import できる (optional と書かれた peer が欠けると、deploy の時まで気づかない)", async () => {
  const definition = await import("../alchemy.run");
  expect(definition.default).toBeDefined();
});

it("定義の env は、binding の表と key が揃うことを型検査に掛ける", () => {
  const definitionSource = readFileSync(
    join(import.meta.dirname, "../alchemy.run.ts"),
    "utf8",
  );
  expect(
    definitionSource.match(/^ {6}\} satisfies DefinitionEnvBindings,$/gm),
  ).toHaveLength(1);
});
