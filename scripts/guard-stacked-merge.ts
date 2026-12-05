import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const MERGE_COMMAND =
  /(?:^|[\s;&|("'])((?:[^\s;&|()"']*\/)?gh)\s+pr\s+merge\b([^;&|\n"']*)/g;

const deletesBranch = (args: readonly string[]) =>
  args.some(
    (arg) => arg === "--delete-branch" || /^-[a-zA-Z]*d[a-zA-Z]*$/.test(arg),
  );

const prRefOf = (args: readonly string[]) =>
  args.find((arg) => !arg.startsWith("-"));

const ghOf = (binary: string) => (args: readonly string[]) =>
  execFileSync(binary.replace(/^~(?=\/)/, process.env.HOME ?? "~"), args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

const downstreamOf = (binary: string, prRef: string | undefined) => {
  const gh = ghOf(binary);
  const head = gh([
    "pr",
    "view",
    ...(prRef === undefined ? [] : [prRef]),
    "--json",
    "headRefName",
    "--jq",
    ".headRefName",
  ]);
  const numbers = gh([
    "pr",
    "list",
    "--state",
    "open",
    "--base",
    head,
    "--json",
    "number",
    "--jq",
    ".[].number",
  ])
    .split("\n")
    .filter((line) => line !== "");
  return { head, numbers };
};

type BranchDeletingMerge = Readonly<{
  binary: string;
  args: readonly string[];
}>;

const branchDeletingMergesIn = (command: string): BranchDeletingMerge[] =>
  [...command.matchAll(MERGE_COMMAND)]
    .map(([, binary = "gh", rest = ""]) => ({
      binary,
      args: rest.trim().split(/\s+/).filter(Boolean),
    }))
    .filter(({ args }) => deletesBranch(args));

const reasonToBlock = ({ binary, args }: BranchDeletingMerge) => {
  try {
    const { head, numbers } = downstreamOf(binary, prRefOf(args));
    return numbers.length === 0
      ? undefined
      : `${head} を base にする open な PR (#${numbers.join(", #")}) がある。--delete-branch を付けて merge すると下流の PR が auto-close され、reopen できない。--delete-branch を外して merge し、${head} は下流の merge の後に消す`;
  } catch (cause) {
    return `--delete-branch を付けた merge の前に、消す branch を base にする open な PR があるかを ${binary} で確かめられなかった (${String(cause).split("\n")[0]})。--delete-branch を外して merge し、branch は下流の PR が無いと確かめてから消す`;
  }
};

const blockReasonOf = (command: string) =>
  branchDeletingMergesIn(command)
    .map(reasonToBlock)
    .find((reason) => reason !== undefined);

const input: { tool_input?: { command?: string } } = JSON.parse(
  readFileSync(0, "utf8"),
);
const reason = blockReasonOf(input.tool_input?.command ?? "");
if (reason !== undefined) {
  process.stderr.write(reason);
  process.exit(2);
}
