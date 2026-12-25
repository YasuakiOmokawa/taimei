import path from "node:path";
import { build, type Rollup } from "vite";
import { expect, it } from "vitest";
import { CONTRACT_MODULES } from "./contract-modules";

const webRoot = path.resolve(import.meta.dirname, "../..");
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

const BRAND_MODULE_INJECTED_BY_FOLDKIT_VITE_PLUGIN =
  "node_modules/foldkit/dist/brand/brand.js";

const FOLDKIT_MODULE = /\/node_modules\/(foldkit|@foldkit)\/|\/web\/foldkit\//;

it("公開ページと dashboard と入口が読む JS に、Foldkit と旧い画面の module が無い (@foldkit/vite-plugin が関数に印を付けるために差し込む 1 つを除く。plugin を消すと落ちるので、除外も消す)", async () => {
  const output = await buildSpa();
  const foldkitModulesLoadedBy = (entryModule: string) =>
    modulesLoadedBy(output, entryModule)
      .filter((id) => FOLDKIT_MODULE.test(id))
      .map((id) => id.replace(/^.*\/(?=(node_modules|web\/foldkit)\/)/, ""));

  expect(foldkitModulesLoadedBy("src/main.ts")).toEqual([
    BRAND_MODULE_INJECTED_BY_FOLDKIT_VITE_PLUGIN,
  ]);
  expect(foldkitModulesLoadedBy("src/app/public/entry.ts")).toEqual([
    BRAND_MODULE_INJECTED_BY_FOLDKIT_VITE_PLUGIN,
  ]);
  expect(foldkitModulesLoadedBy("src/app/dashboard/entry.ts")).toEqual([
    BRAND_MODULE_INJECTED_BY_FOLDKIT_VITE_PLUGIN,
  ]);
}, 60_000);

it("成果物のどの chunk にも、凍結した旧い画面の module が無い", async () => {
  expect(
    (await buildSpa()).flatMap((o) =>
      o.type === "chunk"
        ? o.moduleIds.filter((id) => id.includes("/web/foldkit/"))
        : [],
    ),
  ).toEqual([]);
}, 60_000);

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
