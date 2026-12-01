import path from "node:path";
import { build, type Rollup } from "vite";
import { expect, it } from "vitest";

const webRoot = path.resolve(import.meta.dirname, "../..");
const repoRoot = path.resolve(webRoot, "..");
const CONTRACT_MODULES = [
  "src/spa-contract.ts",
  "db/ids.ts",
  "db/column-values.ts",
].map((file) => path.join(repoRoot, file));
const SERVER_ONLY_PACKAGE_PATH =
  /\/node_modules\/(pg|pg-[^/]+|drizzle-orm|@sentry\/[^/]+|@taimei-code\/auth-client(?:-non-production)?|@connectrpc\/[^/]+|@bufbuild\/[^/]+)\//;
const SECRET_NAMES = [
  "AUTH_SERVICE_KEY",
  "AUTH_SERVICE_URL",
  "HYPERDRIVE",
  "DATABASE_URL",
  "SENTRY_DSN",
];

const buildSpa = async () => {
  const result = (await build({
    configFile: path.join(webRoot, "vite.config.ts"),
    mode: "production",
    logLevel: "silent",
    build: { write: false },
  })) as Rollup.RollupOutput | Rollup.RollupOutput[];
  return [result].flat().flatMap((o) => o.output);
};

it("SPA の成果物に web の外の module は契約だけで、サーバーの module と taimei-auth の SDK と秘密の名前が無い", async () => {
  const output = await buildSpa();
  const moduleIds = output.flatMap((o) =>
    o.type === "chunk" ? Object.keys(o.modules) : [],
  );
  const emittedTexts = output
    .map((o) => (o.type === "chunk" ? o.code : o.source))
    .filter((text) => typeof text === "string");

  expect(moduleIds.length).toBeGreaterThan(0);
  expect(
    moduleIds
      .filter(
        (id) =>
          !id.startsWith("\0") &&
          !id.includes("/node_modules/") &&
          !id.startsWith(`${webRoot}/`),
      )
      .sort(),
  ).toEqual([...CONTRACT_MODULES].sort());
  expect(moduleIds.filter((id) => SERVER_ONLY_PACKAGE_PATH.test(id))).toEqual(
    [],
  );
  expect(
    SECRET_NAMES.filter((name) =>
      emittedTexts.some((text) => text.includes(name)),
    ),
  ).toEqual([]);
}, 60_000);

const cssOf = (output: Awaited<ReturnType<typeof buildSpa>>) =>
  output
    .filter((o) => o.type === "asset" && o.fileName.endsWith(".css"))
    .map((o) => (o.type === "asset" ? String(o.source) : ""))
    .join("\n");

it("repo の root から build しても、PostCSS は web の Tailwind の設定を読み、レベルの記号は Inter より ◎△ と大きさのそろう和文の font で描く", async () => {
  expect(cssOf(await buildSpa())).toMatch(
    /\.font-symbol\{font-family:Hiragino Sans,/,
  );
}, 60_000);
