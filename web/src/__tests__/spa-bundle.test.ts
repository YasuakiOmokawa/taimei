import path from "node:path";
import { build, type Rollup } from "vite";
import { expect, it } from "vitest";
import core from "../../domain-projects/core.json";

const webRoot = path.resolve(import.meta.dirname, "../..");
const CONTRACT_MODULES = core.files
  .map((file) => path.resolve(webRoot, "domain-projects", file))
  .sort();
const SERVER_ONLY_PACKAGE_PATH =
  /\/node_modules\/(pg|pg-[^/]+|drizzle-orm|@sentry\/[^/]+|@taimei-code\/auth-client(?:-non-production)?)\//;
const SECRET_NAMES = [
  "AUTH_SERVICE_URL",
  "HYPERDRIVE",
  "DATABASE_URL",
  "SENTRY_DSN",
];

const buildOnce = async () => {
  const result = (await build({
    configFile: path.join(webRoot, "vite.config.ts"),
    mode: "production",
    logLevel: "silent",
    build: { write: false },
  })) as Rollup.RollupOutput | Rollup.RollupOutput[];
  return [result].flat().flatMap((o) => o.output);
};

let built: ReturnType<typeof buildOnce> | undefined;

const buildSpa = () => (built ??= buildOnce());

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
  ).toEqual(CONTRACT_MODULES);
  expect(moduleIds.filter((id) => SERVER_ONLY_PACKAGE_PATH.test(id))).toEqual(
    [],
  );
  expect(
    SECRET_NAMES.filter((name) =>
      emittedTexts.some((text) => text.includes(name)),
    ),
  ).toEqual([]);
}, 60_000);

const modulesLoadedBy = (
  output: Awaited<ReturnType<typeof buildSpa>>,
  entryModule: string,
) => {
  const chunks = output.filter((o) => o.type === "chunk");
  const entry = chunks.find(({ moduleIds }) =>
    moduleIds.includes(path.join(webRoot, entryModule)),
  );
  if (entry === undefined) {
    throw new Error(`${entryModule} を含む chunk が無い`);
  }
  const loaded = new Set([entry]);
  for (const { imports } of loaded) {
    for (const chunk of chunks.filter(({ fileName }) =>
      imports.includes(fileName),
    )) {
      loaded.add(chunk);
    }
  }
  return [...loaded].flatMap(({ moduleIds }) => moduleIds);
};

const EFFECT_UI_MODULE = /\/node_modules\/effect\/dist\/ui\//;

it("入口が読む JS に、effect/ui と dashboard の画面の module が無い", async () => {
  const output = await buildSpa();
  const dashboardModulesLoadedBy = (entryModule: string) =>
    modulesLoadedBy(output, entryModule).filter(
      (id) =>
        EFFECT_UI_MODULE.test(id) ||
        id.startsWith(path.join(webRoot, "src/app/dashboard/")),
    );

  expect(dashboardModulesLoadedBy("src/main.ts")).toEqual([]);
  expect(dashboardModulesLoadedBy("src/app/dashboard/entry.ts")).toContain(
    path.join(webRoot, "src/app/dashboard/main.ts"),
  );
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
