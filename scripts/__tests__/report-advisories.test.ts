import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { json, text } from "node:stream/consumers";
import { expect, it, onTestFinished } from "vitest";

type Issue = {
  readonly number: number;
  readonly body: string | null;
  readonly pull_request?: object;
};
type Write = { readonly request: string; readonly body: string };

const ISSUES = "/repos/owner/repo/issues";

const reportCommand = () => {
  const workflow = readFileSync(
    ".github/workflows/dependency-advisories.yml",
    "utf8",
  );
  const command = /run: bun audit --json \| (.+)$/m.exec(workflow)?.[1];
  if (command === undefined) {
    throw new Error("workflow が report を流さない");
  }
  return command;
};

const audit = (...found: readonly (readonly [string, string, string])[]) =>
  JSON.stringify(
    Object.fromEntries(
      found.map(([name, id, severity]) => [
        name,
        [
          {
            url: `https://github.com/advisories/${id}`,
            title: `title of ${id}`,
            severity,
            vulnerable_versions: "<1",
          },
        ],
      ]),
    ),
  );

const report = async (
  stdin: string,
  issues: readonly Issue[],
  commentStatus = 201,
) => {
  const writes: Write[] = [];
  const server = createServer(async (request, response) => {
    const path = request.url ?? "";
    if (request.method === "GET") {
      response.end(JSON.stringify(path.startsWith(`${ISSUES}?`) ? issues : {}));
      return;
    }
    const sent = Object(await json(request));
    writes.push({
      request: `${request.method} ${path}`,
      body: String(sent.body),
    });
    response.writeHead(path.endsWith("/comments") ? commentStatus : 200);
    response.end("{}");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => void server.close());
  const { port } = server.address() as AddressInfo;
  const child = spawn("bash", ["-c", reportCommand()], {
    env: {
      ...process.env,
      GITHUB_API_URL: `http://127.0.0.1:${port}`,
      GITHUB_REPOSITORY: "owner/repo",
      GITHUB_TOKEN: "token",
    },
  });
  child.stdin.end(stdin);
  const [stderr, exitCode] = await Promise.all([
    text(child.stderr),
    new Promise((resolve) => child.on("close", resolve)),
  ]);
  return { exitCode, stderr, writes };
};

const issueListing = async (stdin: string): Promise<Issue> => {
  const { writes } = await report(stdin, []);
  return { number: 1, body: writes[0]?.body ?? null };
};

const LOW = audit(["a", "GHSA-low", "low"]);
const LOW_AND_MODERATE = audit(
  ["a", "GHSA-low", "low"],
  ["b", "GHSA-moderate", "moderate"],
);

it("open の issue が無ければ、high 未満も含む全件を、重い順に載せた issue を 1 つ作る (label の付いた pull request は issue と数えない)", async () => {
  const { exitCode, writes } = await report(LOW_AND_MODERATE, [
    { number: 9, body: "", pull_request: {} },
  ]);

  expect(exitCode).toBe(0);
  expect(writes).toEqual([
    {
      request: `POST ${ISSUES}`,
      body: expect.stringMatching(
        /\| b \| moderate \|.*GHSA-moderate[^]*\| a \| low \|.*GHSA-low/,
      ),
    },
  ]);
});

it("前の回と同じ advisory なら何も書かない", async () => {
  const { exitCode, writes } = await report(LOW, [await issueListing(LOW)]);

  expect(exitCode).toBe(0);
  expect(writes).toEqual([]);
});

it("増えた advisory だけを comment してから、本文を更新する", async () => {
  const { writes } = await report(LOW_AND_MODERATE, [await issueListing(LOW)]);

  expect(writes.map(({ request }) => request)).toEqual([
    `POST ${ISSUES}/1/comments`,
    `PATCH ${ISSUES}/1`,
  ]);
  expect(writes[0]?.body).toContain("GHSA-moderate");
  expect(writes[0]?.body).not.toContain("GHSA-low");
});

it("advisory が無くなった回は、comment せずに本文だけを更新する", async () => {
  const { writes } = await report("{}", [await issueListing(LOW)]);

  expect(writes).toEqual([
    {
      request: `PATCH ${ISSUES}/1`,
      body: expect.stringContaining("advisory は無い。"),
    },
  ]);
});

it("comment に失敗したら本文を更新しない (更新すると次の回は既知になり、知らせが二度と出ない)", async () => {
  const { exitCode, writes } = await report(
    LOW_AND_MODERATE,
    [await issueListing(LOW)],
    503,
  );

  expect(exitCode).toBe(1);
  expect(writes.map(({ request }) => request)).toEqual([
    `POST ${ISSUES}/1/comments`,
  ]);
});

it("@scope の package 名を mention にしない", async () => {
  const { writes } = await report(audit(["@scope/a", "GHSA-low", "low"]), []);

  const [, ...shown] = writes[0]?.body.split("\n") ?? [];
  expect(shown.join()).toContain("scope/a");
  expect(shown.join()).not.toContain("@scope");
});

it.each([
  ["bun audit の出力が空", "", []],
  ["bun audit の出力が JSON でない", "error: could not reach", []],
  [
    "open の issue が 2 件あり、更新する先が決まらない",
    LOW,
    [
      { number: 1, body: "" },
      { number: 2, body: "" },
    ],
  ],
])("%s なら、何も書かずに失敗する", async (_, stdin, issues) => {
  const { exitCode, writes } = await report(stdin, issues);

  expect(exitCode).toBe(1);
  expect(writes).toEqual([]);
});
