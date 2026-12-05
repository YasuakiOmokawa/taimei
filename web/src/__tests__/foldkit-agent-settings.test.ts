import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
type AgentSettings = {
  readonly skillOverrides: Readonly<Record<string, string>>;
};

const readRepoFile = (file: string) =>
  readFileSync(path.join(REPO_ROOT, file), "utf8");

const upstreamSkillNames = () =>
  execFileSync(
    "git",
    ["ls-files", "--", ":(glob)repos/**/.claude/skills/*/SKILL.md"],
    { cwd: REPO_ROOT, encoding: "utf8" },
  )
    .trim()
    .split("\n")
    .map((file) => path.basename(path.dirname(file)));

const agentSettings: AgentSettings = JSON.parse(
  readRepoFile(".claude/settings.json"),
);

describe("写した Foldkit の repo は、taimei の agent の設定と噛み合う", () => {
  it("repos/ の下の .claude/skills が持つ上流の skill は、どれも .claude/settings.json の skillOverrides で off にする (上流の repo を保守するための skill で、taimei の作業には使わない)", () => {
    expect(
      upstreamSkillNames().filter(
        (name) => agentSettings.skillOverrides[name] !== "off",
      ),
    ).toEqual([]);
  });
});
