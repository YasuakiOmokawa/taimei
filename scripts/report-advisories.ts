import { ok as ensure } from "node:assert";
import { text } from "node:stream/consumers";

const LABEL = "dependency-advisories";
const TITLE = "依存の advisory の一覧 (CI で止まらない high 未満を含む)";
const LISTED_KEYS = /<!-- advisories: (.*?) -->/;
const SEVERITIES = ["critical", "high", "moderate", "low"];

type Advisory = {
  readonly key: string;
  readonly packageName: string;
  readonly severity: string;
  readonly link: string;
  readonly title: string;
  readonly versions: string;
};

const fieldOf = (value: unknown, field: string): unknown =>
  typeof value === "object" && value !== null
    ? Object.getOwnPropertyDescriptor(value, field)?.value
    : undefined;

const textOf = (value: unknown, field: string) => {
  const found = fieldOf(value, field);
  ensure(typeof found === "string", `${field} が文字列でない`);
  return found;
};

const listOf = (value: unknown, what: string): readonly unknown[] => {
  ensure(Array.isArray(value), `${what} が配列でない`);
  return value;
};

const withoutMention = (value: string) => value.replaceAll("@", "@\u200b");

const cell = (value: string) =>
  withoutMention(value).replaceAll("|", "\\|").replaceAll(/\s+/g, " ");

const advisoriesIn = (auditOutput: string): readonly Advisory[] => {
  const audit: unknown = JSON.parse(auditOutput);
  ensure(
    typeof audit === "object" && audit !== null && !Array.isArray(audit),
    "bun audit --json の出力が object でない",
  );
  return Object.entries(audit)
    .flatMap(([packageName, found]) =>
      listOf(found, `${packageName} の advisory`).map((advisory) => {
        const url = textOf(advisory, "url");
        const id = url.split("/").at(-1) ?? url;
        return {
          key: `${packageName}:${id}`,
          packageName,
          severity: textOf(advisory, "severity"),
          link: `[${id}](${url})`,
          title: textOf(advisory, "title"),
          versions: textOf(advisory, "vulnerable_versions"),
        };
      }),
    )
    .toSorted(
      (a, b) =>
        SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) ||
        a.key.localeCompare(b.key),
    );
};

const issueBody = (advisories: readonly Advisory[]) =>
  [
    `<!-- advisories: ${advisories.map(({ key }) => key).join(", ")} -->`,
    "毎日の `bun audit --json` が見つけた advisory の一覧。前の回に無かった advisory は comment で知らせる (ADR-0001)。",
    "",
    ...(advisories.length === 0
      ? ["advisory は無い。"]
      : [
          "| package | severity | advisory | 対象の版 |",
          "|---|---|---|---|",
          ...advisories.map(
            ({ packageName, severity, link, title, versions }) =>
              `| ${cell(packageName)} | ${severity} | ${link} ${cell(title)} | ${cell(versions)} |`,
          ),
        ]),
  ].join("\n");

const commentBody = (added: readonly Advisory[]) =>
  [
    "前の回に無かった advisory:",
    "",
    ...added.map(
      ({ packageName, severity, link, title }) =>
        `- ${link} ${cell(packageName)} (${severity}) ${cell(title)}`,
    ),
  ].join("\n");

const github = async (method: string, path: string, body?: object) => {
  const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_TOKEN } = process.env;
  ensure(GITHUB_API_URL && GITHUB_REPOSITORY && GITHUB_TOKEN);
  const response = await fetch(
    `${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/issues${path}`,
    {
      method,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${GITHUB_TOKEN}`,
      },
      ...(body && { body: JSON.stringify(body) }),
    },
  );
  ensure(
    response.ok,
    `${method} /issues${path} が ${response.status} を返した`,
  );
  const answer: unknown = await response.json();
  return answer;
};

const advisories = advisoriesIn(await text(process.stdin));
const body = issueBody(advisories);
const issues = listOf(
  await github("GET", `?labels=${LABEL}&state=open&per_page=100`),
  "issue の一覧",
).filter((issue) => fieldOf(issue, "pull_request") === undefined);
ensure(
  issues.length <= 1,
  `label ${LABEL} の open の issue が ${issues.length} 件ある`,
);

if (issues.length === 0) {
  await github("POST", "", { title: TITLE, body, labels: [LABEL] });
} else {
  const number = fieldOf(issues[0], "number");
  ensure(typeof number === "number", "issue に number が無い");
  const before = fieldOf(issues[0], "body") ?? "";
  ensure(typeof before === "string", "issue の body が文字列でない");
  const listed = new Set(LISTED_KEYS.exec(before)?.[1]?.split(", "));
  const added = advisories.filter(({ key }) => !listed.has(key));
  if (added.length > 0) {
    await github("POST", `/${number}/comments`, { body: commentBody(added) });
  }
  if (before !== body) {
    await github("PATCH", `/${number}`, { body });
  }
}
