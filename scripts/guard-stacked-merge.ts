import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { commandsIn } from "./shell-commands";

type BranchDeletingMerge = Readonly<{
  binary: string;
  prRef: string | undefined;
  repo: string | undefined;
}>;

const branchDeletingMergeBy = (
  binary: string,
  args: string[],
): BranchDeletingMerge[] => {
  const { values, positionals } = parseArgs({
    args,
    strict: false,
    allowPositionals: true,
    options: {
      "delete-branch": { type: "boolean", short: "d", default: false },
      repo: { type: "string", short: "R" },
      "author-email": { type: "string", short: "A" },
      body: { type: "string", short: "b" },
      "body-file": { type: "string", short: "F" },
      "match-head-commit": { type: "string" },
      subject: { type: "string", short: "t" },
    },
  });
  const [group, action, prRef] = positionals;
  const keepsBranch = /^(?:0|f|false)$/i.test(String(values["delete-branch"]));
  return `${group} ${action}` === "pr merge" && !keepsBranch
    ? [{ binary, prRef, repo: values.repo?.toString() }]
    : [];
};

const branchDeletingMergesIn = (command: string) =>
  commandsIn(command).flatMap((words) =>
    words.flatMap((word, index) =>
      /(?:^|\/)gh$/.test(word)
        ? branchDeletingMergeBy(word, words.slice(index + 1))
        : [],
    ),
  );

const executableOf = (binary: string) => {
  if (binary !== "gh" && !/^~?\//.test(binary)) {
    throw new Error(`${binary} はどの file か決まらないので実行しない`);
  }
  return binary.replace(/^~/, process.env.HOME ?? "~");
};

const ghOf = (binary: string) => (args: readonly string[]) =>
  execFileSync(executableOf(binary), args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

const readable = (value: string) => {
  if (/[$`]/.test(value)) {
    throw new Error(`${value} が何になるかは実行するまで分からない`);
  }
  return value;
};

const downstreamOf = ({ binary, prRef, repo }: BranchDeletingMerge) => {
  const gh = ghOf(binary);
  const inRepo = repo === undefined ? [] : ["--repo", readable(repo)];
  const head = gh([
    "pr",
    "view",
    ...(prRef === undefined ? [] : [readable(prRef)]),
    ...inRepo,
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
    ...inRepo,
    "--json",
    "number",
    "--jq",
    ".[].number",
  ])
    .split("\n")
    .filter((line) => line !== "");
  return { head, numbers };
};

const reasonToBlock = (merge: BranchDeletingMerge) => {
  try {
    const { head, numbers } = downstreamOf(merge);
    return numbers.length === 0
      ? undefined
      : `${head} を base にする open な PR (#${numbers.join(", #")}) がある。--delete-branch を付けて merge すると下流の PR が auto-close され、reopen できない。--delete-branch を外して merge し、${head} は下流の merge の後に消す`;
  } catch (cause) {
    return `--delete-branch を付けた merge の前に、消す branch を base にする open な PR があるかを ${merge.binary} で確かめられなかった (${String(cause).split("\n")[0]})。--delete-branch を外して merge し、branch は下流の PR が無いと確かめてから消す`;
  }
};

const LOOKS_LIKE_BRANCH_DELETING_MERGE =
  /\bpr\b[\s\S]*\bmerge\b[\s\S]*(?:--delete-branch|\s-[a-zA-Z]*d)/;

const blockReasonOf = (command: string) => {
  try {
    return branchDeletingMergesIn(command)
      .map(reasonToBlock)
      .find((reason) => reason !== undefined);
  } catch (cause) {
    return LOOKS_LIKE_BRANCH_DELETING_MERGE.test(command)
      ? `command を読み切れない (${String(cause)}) ので、branch を消す merge かを確かめられなかった。引用符と括弧を閉じるか、--delete-branch を外して merge する`
      : undefined;
  }
};

const input: { tool_input?: { command?: string } } = JSON.parse(
  readFileSync(0, "utf8"),
);
const reason = blockReasonOf(input.tool_input?.command ?? "");
if (reason !== undefined) {
  process.stderr.write(reason);
  process.exit(2);
}
