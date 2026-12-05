import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TeamManagementGroup } from "../spa-contract";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");

type TeamManagementEndpoint = keyof (typeof TeamManagementGroup)["endpoints"];

const COVERAGE: Record<
  TeamManagementEndpoint,
  { readonly glossary: string; readonly e2eControl: string }
> = {
  create: { glossary: "チームの作成", e2eControl: "チームを作る" },
  rename: { glossary: "チームの名前の変更", e2eControl: "名前を変える" },
  delete: { glossary: "チームの削除", e2eControl: "チームを削除" },
  addSkill: { glossary: "スキルの追加", e2eControl: "スキルを足す" },
  removeSkill: { glossary: "スキルの削除", e2eControl: " を削除" },
  assign: { glossary: "メンバーの割り当て", e2eControl: "割り当てる" },
  unassign: { glossary: "メンバーを外すこと", e2eControl: " を外す" },
};

const readRepoFile = (file: string) =>
  readFileSync(path.join(REPO_ROOT, file), "utf8");

const teamManagementDefinition = () => {
  const glossary = readRepoFile("GLOSSARY.md");
  const start = glossary.indexOf("**チームの管理**:");
  return glossary.slice(start, glossary.indexOf("\n\n", start));
};

const coverage = Object.entries(COVERAGE).map(([endpoint, covered]) => ({
  endpoint,
  ...covered,
}));

describe("チームの管理 (契約の TeamManagementGroup) の endpoint", () => {
  it("どれも、この試験の表に用語集の語と e2e の部品の名前を持つ (endpoint を足したら表に足す)", () => {
    expect(Object.keys(TeamManagementGroup.endpoints).sort()).toEqual(
      Object.keys(COVERAGE).sort(),
    );
  });

  it.each(["glossary", "e2eControl"] as const)(
    "表の %s は endpoint ごとに違う (既にある語を写すと、足した操作を載せずに通ってしまう)",
    (column) => {
      const values = coverage.map((covered) => covered[column]);

      expect(new Set(values).size).toBe(values.length);
    },
  );

  it.each(coverage)(
    "$endpoint は GLOSSARY.md の「チームの管理」に「$glossary」として載る",
    ({ glossary }) => {
      expect(teamManagementDefinition()).toContain(glossary);
    },
  );

  it.each(coverage)(
    "$endpoint は、壊れたら致命的な導線として e2e/tests/teams.spec.ts が管理者の操作 (「$e2eControl」) を通す",
    ({ e2eControl }) => {
      expect(readRepoFile("e2e/tests/teams.spec.ts")).toContain(e2eControl);
    },
  );
});
