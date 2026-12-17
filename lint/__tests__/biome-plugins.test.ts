import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";

const REPO_ROOT = path.join(import.meta.dirname, "../..");

const diagnosticsOf = (dirLikeInRepo: string, source: string) => {
  const scratch = mkdtempSync(path.join(tmpdir(), "biome-fixture-"));
  try {
    const dir = path.join(scratch, dirLikeInRepo);
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, "fixture.ts");
    writeFileSync(file, source);
    const { stdout } = spawnSync(
      "bunx",
      ["biome", "lint", `--config-path=${REPO_ROOT}`, "--reporter=json", file],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    const report: {
      diagnostics: ReadonlyArray<{ category: string; message: string }>;
    } = JSON.parse(stdout);
    return report.diagnostics;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
};

const pluginMessagesOf = (dirLikeInRepo: string, source: string) =>
  diagnosticsOf(dirLikeInRepo, source)
    .filter(({ category }) => category === "plugin")
    .map(({ message }) => message);

it("試験でアプリのコードに { db: tx } と superuser の tx を渡すと、Biome の plugin が taimei_app の role の db を使うよう指摘する", () => {
  expect(
    pluginMessagesOf(
      "src/lib/__tests__",
      "export const run = (purge: (args: { db: unknown }) => void, tx: unknown) => purge({ db: tx });\n",
    ),
  ).toEqual([expect.stringContaining("asAppRole")]);
});

it("src と db に Repository の名前の宣言を書くと、Biome の plugin が Service から Db を直接使うよう指摘する", () => {
  expect(
    pluginMessagesOf(
      "src/services",
      "export class TeamRepository {}\nexport const skillRepositories = [];\n",
    ),
  ).toEqual([
    expect.stringContaining("Repository 層は作らない"),
    expect.stringContaining("Repository 層は作らない"),
  ]);
});

it("事業所 id の brand を taimei で作ると、Biome の plugin が契約の CompanyId を使うよう指摘する (同じ名前の brand は型の上で区別されない)", () => {
  expect(
    pluginMessagesOf(
      "src/lib",
      'import { Schema } from "effect";\n\nexport const CompanyId = Schema.String.pipe(Schema.brand("CompanyId"));\n',
    ),
  ).toEqual([expect.stringContaining("@taimei-code/auth-client/consumer-api")]);
});

it("SDK の root から COMPANY_ID_PATTERN を import すると、Biome が契約の CompanyId を使うよう指摘する", () => {
  expect(
    diagnosticsOf(
      "src/lib",
      'import { COMPANY_ID_PATTERN } from "@taimei-code/auth-client";\n\nexport const pattern = COMPANY_ID_PATTERN;\n',
    ).map(({ category, message }) => ({ category, message })),
  ).toEqual([
    {
      category: "lint/style/noRestrictedImports",
      message: expect.stringContaining("@taimei-code/auth-client/consumer-api"),
    },
  ]);
});

it.each([
  [
    "SDK の root の guard",
    'import { createAuthGuard } from "@taimei-code/auth-client";\n\nexport const guard = createAuthGuard;\n',
  ],
  [
    "SDK の root の cookie の helper",
    'import { extractSessionTokenFromCookieHeader } from "@taimei-code/auth-client";\n\nexport const read = extractSessionTokenFromCookieHeader;\n',
  ],
  [
    "Connect の transport",
    'import { createConnectTransport } from "@connectrpc/connect-web";\n\nexport const transport = createConnectTransport;\n',
  ],
  [
    "SDK の guard の subpath",
    'import * as guard from "@taimei-code/auth-client/guard";\n\nexport const g = guard;\n',
  ],
])(
  "%s を import すると、Biome が契約の client を使うよう指摘する",
  (_, source) => {
    expect(
      diagnosticsOf("src/lib", source).map(({ category }) => category),
    ).toEqual(["lint/style/noRestrictedImports"]);
  },
);

it("src の Service が eq(table.companyId, ...) を直に書くと、Biome の plugin が companyFilter を通すよう指摘する", () => {
  expect(
    pluginMessagesOf(
      "src/services",
      'import { eq } from "drizzle-orm";\n\nexport const filter = (table: { companyId: unknown }, id: string) => eq(table.companyId, id);\n',
    ),
  ).toEqual([expect.stringContaining("companyFilter")]);
});

it("SDK の root の、taimei-auth の画面の URL builder は import できる", () => {
  expect(
    diagnosticsOf(
      "src/lib",
      'import { buildAccountUrl } from "@taimei-code/auth-client";\n\nexport const url = buildAccountUrl;\n',
    ),
  ).toEqual([]);
});

it("試験でない file で CompanyId を作ると、Biome の plugin が session か DB から受け取るよう指摘する", () => {
  expect(
    pluginMessagesOf(
      "src/services",
      'import { CompanyId } from "@taimei-code/auth-client/consumer-api";\nimport { Schema } from "effect";\n\nexport const made = CompanyId.make("x");\nexport const maybe = CompanyId.makeOption("x");\nexport const decoded = Schema.decodeUnknownSync(CompanyId)("x");\n',
    ),
  ).toEqual([
    expect.stringContaining("src/auth.ts"),
    expect.stringContaining("src/auth.ts"),
    expect.stringContaining("src/auth.ts"),
  ]);
});

it("試験の file では CompanyId を作っても Biome の plugin は指摘しない (試験は fixture の id を作る)", () => {
  expect(
    pluginMessagesOf(
      "src/services/__tests__",
      'import { CompanyId } from "@taimei-code/auth-client/consumer-api";\n\nexport const made = CompanyId.make("x");\n',
    ),
  ).toEqual([]);
});
