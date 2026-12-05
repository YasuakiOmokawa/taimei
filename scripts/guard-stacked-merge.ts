import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const MERGE_COMMAND = /(?:^|[\s;&|/(])gh\s+pr\s+merge\b([^;&|\n]*)/g;

const deletesBranch = (args: readonly string[]) =>
  args.some(
    (arg) => arg === "--delete-branch" || /^-[a-zA-Z]*d[a-zA-Z]*$/.test(arg),
  );

const prRefOf = (args: readonly string[]) =>
  args.find((arg) => !arg.startsWith("-"));

const gh = (args: readonly string[]) =>
  execFileSync("gh", args, { encoding: "utf8" }).trim();

const headBranchOf = (prRef: string | undefined) =>
  gh([
    "pr",
    "view",
    ...(prRef === undefined ? [] : [prRef]),
    "--json",
    "headRefName",
    "--jq",
    ".headRefName",
  ]);

const openPrsBasedOn = (branch: string) =>
  gh([
    "pr",
    "list",
    "--state",
    "open",
    "--base",
    branch,
    "--json",
    "number",
    "--jq",
    ".[].number",
  ])
    .split("\n")
    .filter((line) => line !== "");

const blockReasonOf = (command: string) => {
  for (const [, rest = ""] of command.matchAll(MERGE_COMMAND)) {
    const args = rest.trim().split(/\s+/).filter(Boolean);
    if (!deletesBranch(args)) {
      continue;
    }
    const head = headBranchOf(prRefOf(args));
    const downstream = openPrsBasedOn(head);
    if (downstream.length > 0) {
      return `${head} を base にする open な PR (#${downstream.join(", #")}) がある。--delete-branch を付けて merge すると下流の PR が auto-close され、reopen できない。--delete-branch を外して merge し、${head} は下流の merge の後に消す`;
    }
  }
  return undefined;
};

const input: { tool_input?: { command?: string } } = JSON.parse(
  readFileSync(0, "utf8"),
);
const reason = blockReasonOf(input.tool_input?.command ?? "");
if (reason !== undefined) {
  process.stderr.write(reason);
  process.exit(2);
}
