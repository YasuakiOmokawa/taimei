import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { stubCommands } from "./stub-commands";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const GUARD = path.join(REPO_ROOT, "scripts/guard-stacked-merge.ts");

const FAKE_GH = `case "$*" in
  "pr view 41 --json headRefName --jq .headRefName") echo feat/upstream ;;
  "pr view --json headRefName --jq .headRefName") echo feat/upstream ;;
  "pr view 50 --json headRefName --jq .headRefName") echo feat/leaf ;;
  "pr list --state open --base feat/upstream --json number --jq .[].number") printf '42\\n43\\n' ;;
  "pr list --state open --base feat/leaf --json number --jq .[].number") ;;
  "pr view 7 --repo owner/repo --json headRefName --jq .headRefName") echo feat/other-repo ;;
  "pr list --state open --base feat/other-repo --repo owner/repo --json number --jq .[].number") printf '42\\n43\\n' ;;
  "pr view 99 --json headRefName --jq .headRefName") echo "HTTP 403" >&2; exit 1 ;;
  *) echo "unexpected gh $*" >&2; exit 1 ;;
esac`;

const runGuard = (commandWithGhPath: string) => {
  const { dir, PATH } = stubCommands({ gh: FAKE_GH });
  const command = commandWithGhPath.replaceAll("<gh-path>", `${dir}/gh`);
  return spawnSync("bun", [GUARD], {
    input: JSON.stringify({ tool_name: "Bash", tool_input: { command } }),
    encoding: "utf8",
    env: { ...process.env, PATH },
  });
};

describe("gh pr merge の前の hook", () => {
  it.each([
    "gh pr merge 41 --squash --delete-branch",
    "<gh-path> pr merge 41 -d --merge",
    "gh pr merge --merge -sd",
    "git fetch && gh pr merge 41 --delete-branch",
    `bash -c "<gh-path> pr merge 41 --delete-branch"`,
    `gh pr merge 41 --merge --subject "feat: x (#41)" --delete-branch`,
    "gh pr merge 41 --merge --body 'done' -d",
    "gh pr merge 41 --merge \\\n  --delete-branch",
    "gh pr merge 41 --merge --delete-branch=true",
    "gh -R owner/repo pr merge 7 --delete-branch",
    "gh pr -R owner/repo merge 7 --delete-branch",
    "gh pr merge 7 --delete-branch --repo=owner/repo",
    `gh pr merge "41" --delete-branch`,
    `gh pr merge 41 --merge --body "$(cat <<'EOT'\nit's "done" (x\nEOT\n)" --delete-branch`,
    "cat > note.md <<-EOF\n\tdon't\n\tEOF\ngh pr merge 41 -d",
    "# don't\ngh pr merge 41 -d",
    "gh pr merge 41 --body $'it\\'s' -d",
    "if ! gh pr merge 41 -d > log 2>&1; then exit 1; fi",
    "url=$(gh pr merge 41 -d)",
    "echo `gh pr merge 41 -d`",
    "(cd web; gh pr merge 41 -dm)",
    "eval 'gh pr merge 41 -d'",
    "bash -ce 'gh pr merge 41 -d'",
    "bash -o pipefail -c -- 'gh pr merge 41 -d'",
    "ssh host 'gh pr merge 41 -d'",
    "bash <<'EOF'\ngh pr merge 41 -d\nEOF",
    "bash <<< 'gh pr merge 41 -d'",
    "cat <<EOF\n$(gh pr merge 41 -d)\nEOF",
    "echo ${X:-$(gh pr merge 41 -d)}",
    "echo $((1<<2))\ngh pr merge 41 -d",
    "(( x = 1 << 3 ))\ngh pr merge 41 -d",
    "cat <<EOF\nEOF) it's\nEOF\ngh pr merge 41 -d",
    "echo 'gh pr merge 41 -d' | bash",
    "echo gh pr merge 41 -d | bash",
    "echo 'gh pr merge 41 -d' |\n  bash",
    "echo 'gh pr merge 41 -d' |& tee log | bash -s",
    "printf 'cd web\\ngh pr merge 41 -d\\n' | sh",
    "cat <<'EOF' | bash\ngh pr merge 41 -d\nEOF",
    "bash <(echo 'gh pr merge 41 -d')",
    `echo "gh pr merge 41 --body 'A & B' -d" | bash`,
    `echo 'gh pr merge 7 -d --repo="owner/repo"' | bash`,
    "cat <(echo 'gh pr merge 41 -d') | bash",
    "gh pr merge 41 --body-file <(echo hi) -d",
    "echo 'gh pr merge 41 -d' | /usr/bin/env timeout 60 nohup bash",
    "echo 'gh pr merge 41 -d' | # run\n\nsudo bash",
    "printf '%s\\n' '# merge' 'gh pr merge 41 -d' | bash",
    "echo 'gh pr merge 41 \\\n -d' | bash",
    "cat <<'EOF' |\ndon't\nEOF\nwc -l\ngh pr merge 41 -d # that's all",
    `gh pr merge 41 '-d'; echo "it's" | sh`,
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
    `gh pr merge "$PR" --merge --delete-branch`,
    "gh pr merge $(cat number) -d",
    "gh pr merge `cat number` -d",
    `bash -c "gh pr merge $PR -d"`,
    `gh pr merge 41 -R "$REPO" -d`,
  ])(
    "番号か repo が実行するまで分からない merge (%s) を止め、外して merge するよう出す",
    (command) => {
      const { status, stderr } = runGuard(command);

      expect(status).toBe(2);
      expect(stderr).toContain("が何になるかは実行するまで分からない");
      expect(stderr).toContain("--delete-branch を外して merge");
    },
  );

  it("引用符や $( が閉じていなくて読み切れない時は、branch を消す merge に見えれば止める", () => {
    const { status, stderr } = runGuard(
      `echo "$(case a in a) echo '"' ;; esac)"; gh pr merge 41 -d`,
    );

    expect(status).toBe(2);
    expect(stderr).toContain("command を読み切れない");
    expect(stderr).toContain("--delete-branch を外して merge");
  });

  it.each(["./gh", "../bin/gh", "bin/gh", "$HOME/bin/gh", "~x/gh"])(
    "どの file か決まらない path の gh (%s) は、実行せずに止める",
    (binary) => {
      const { status, stderr } = runGuard(`echo ${binary} pr merge 41 -d`);

      expect(status).toBe(2);
      expect(stderr).toContain("実行しない");
      expect(stderr).toContain("--delete-branch を外して merge");
    },
  );

  it.each([
    "gh pr merge 41 --squash",
    "gh pr merge 50 --squash --delete-branch",
    "gh pr merge 41 --merge --delete-branch=false",
    "gh pr merge 41 --merge && git branch -d feat/x",
    "gh pr merge 41 --merge\ngit branch -d feat/x",
    "gh pr merge 41 --merge --subject 'drop --delete-branch'",
    "gh pr merge 41 -bdone",
    "gh pr merge 41 --merge # -d",
    "cat > note.md <<'EOF'\ngh pr merge 41 --delete-branch\nEOF",
    "git commit -m 'gh pr merge 41 --delete-branch'",
    "cat > note.md <<'EOF'\n$(gh pr merge 41 -d)\nEOF",
    "grep -c 'gh pr merge 41 -d' note.md",
    "echo 'gh pr merge 41 -d' | tee note.md; bash x.sh",
    "echo 'gh pr merge 41 -d' || bash x.sh",
    `gh pr merge 50 -d; echo "it's done" | ssh host cat`,
    "bash check.sh | grep -c 'gh pr merge 41 -d'",
    "grep -rn 'gh pr merge 41 -d' docs | grep -v sh",
    "cat <<'EOF' |\ngh pr merge 41 -d\nEOF\ntee note.md",
    "bash <<'EOF'\ngit commit -m 'gh pr merge 41 -d'\nEOF",
    "diff <(echo 'gh pr merge 41 -d') note.md",
    `echo "it's`,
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
