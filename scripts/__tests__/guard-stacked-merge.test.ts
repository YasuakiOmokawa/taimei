import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const GUARD = path.join(REPO_ROOT, "scripts/guard-stacked-merge.ts");

const FAKE_GH = `#!/usr/bin/env bash
case "$*" in
  "pr view 41 --json headRefName --jq .headRefName") echo feat/upstream ;;
  "pr view --json headRefName --jq .headRefName") echo feat/upstream ;;
  "pr view 50 --json headRefName --jq .headRefName") echo feat/leaf ;;
  "pr list --state open --base feat/upstream --json number --jq .[].number") printf '42\\n43\\n' ;;
  "pr list --state open --base feat/leaf --json number --jq .[].number") ;;
  "pr view 99 --json headRefName --jq .headRefName") echo "HTTP 403" >&2; exit 1 ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac
`;

let dir: string | undefined;
afterEach(() => {
  if (dir !== undefined) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const runGuard = (commandWithGhPath: string) => {
  dir = mkdtempSync(path.join(tmpdir(), "guard-stacked-merge-"));
  const gh = path.join(dir, "gh");
  writeFileSync(gh, FAKE_GH);
  chmodSync(gh, 0o755);
  const command = commandWithGhPath.replaceAll("<gh-path>", gh);
  return spawnSync("bun", [GUARD], {
    input: JSON.stringify({ tool_name: "Bash", tool_input: { command } }),
    encoding: "utf8",
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
  });
};

describe("gh pr merge の前の hook", () => {
  it.each([
    "gh pr merge 41 --squash --delete-branch",
    "<gh-path> pr merge 41 -d --merge",
    "gh pr merge --merge -sd",
    "git fetch && gh pr merge 41 --delete-branch",
    `bash -c "<gh-path> pr merge 41 --delete-branch"`,
  ])(
    "下流の open な PR の base を --delete-branch で消す merge (%s) を止め、下流の番号と直し方を出す",
    (command) => {
      const { status, stderr } = runGuard(command);

      expect(status).toBe(2);
      expect(stderr).toContain("#42, #43");
      expect(stderr).toContain("--delete-branch を外して merge");
    },
  );

  it("下流を確かめる gh が失敗すると、--delete-branch の merge を止め、外して merge するよう出す", () => {
    const { status, stderr } = runGuard("gh pr merge 99 --delete-branch");

    expect(status).toBe(2);
    expect(stderr).toContain("確かめられなかった");
    expect(stderr).toContain("--delete-branch を外して merge");
  });

  it.each([
    "gh pr merge 41 --squash",
    "gh pr merge 50 --squash --delete-branch",
    "gh pr view 41",
    "echo done",
  ])("下流が無いか、branch を消さない command (%s) は通す", (command) => {
    const { status, stderr } = runGuard(command);

    expect(stderr).toBe("");
    expect(status).toBe(0);
  });

  it(".claude/settings.json の PreToolUse の Bash の hook が、この script を呼ぶ", () => {
    const settings = JSON.parse(
      readFileSync(path.join(REPO_ROOT, ".claude/settings.json"), "utf8"),
    );

    expect(settings.hooks.PreToolUse).toContainEqual({
      matcher: "Bash",
      hooks: [
        {
          type: "command",
          command: 'bun "$CLAUDE_PROJECT_DIR/scripts/guard-stacked-merge.ts"',
        },
      ],
    });
  });
});
