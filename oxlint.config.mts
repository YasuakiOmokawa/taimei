import recommended from "@foldkit/oxlint-plugin/recommended.json" with {
  type: "json",
};
import { defineConfig, type OxlintOverride } from "oxlint";

export type RestrictedImport = {
  readonly group: readonly string[];
  readonly importNames?: readonly string[];
  readonly message: string;
  readonly allowedIn: readonly string[];
};

const POOL_MESSAGE =
  "要求ごとの Pool を開く db/drizzle/pool は Worker の入口 (src/worker.ts) と db/drizzle/client.ts だけが使う。query は Service の中で Db・ReadDb から書く";

const CLIENT_MESSAGE =
  "接続を持つ db/drizzle/client の db は、Service の実行口 (src/services/index.ts)・Worker の入口 (src/worker.ts)・本番以外の入口 (testing/non-production-database.ts) だけが使う。query は Service の中で Db・ReadDb から書く";

const EFFECT_HTTP = {
  group: ["effect/http"],
  message:
    "handler は契約が decode した値を受け、成功の値を返す。effect/http を使えるのは、契約の web handler を組む src/spa-http-api.ts、SPA の契約の client を作る web/src/shared/spa-http-client.ts、auth ホストへの契約の client を作る src/auth.ts だけ (ADR-0007)",
};

const SENTRY = {
  group: ["@sentry/**"],
  message:
    "Sentry の SDK は Worker の入口 (src/worker.ts) だけが使う。報告は src/lib/report-error.ts の reportError",
};

export const OUTSIDE_WEB_RESTRICTED_IMPORTS: readonly RestrictedImport[] = [
  {
    group: ["**/drizzle/pool", "./pool"],
    message: POOL_MESSAGE,
    allowedIn: [
      "db/__tests__/client.test.ts",
      "db/drizzle/client.ts",
      "src/__tests__/worker.test.ts",
      "src/worker.ts",
      "testing/__tests__/staging-worker.test.ts",
      "testing/check-staging-database.ts",
      "testing/staging-worker.ts",
    ],
  },
  {
    group: ["**/drizzle/client"],
    message: CLIENT_MESSAGE,
    allowedIn: [
      "db/__tests__/client.test.ts",
      "src/__tests__/worker.test.ts",
      "src/services/index.ts",
      "src/worker.ts",
      "testing/non-production-database.ts",
    ],
  },
  {
    ...EFFECT_HTTP,
    allowedIn: [
      "src/__tests__/fake-auth-host.ts",
      "src/auth.ts",
      "src/spa-http-api.ts",
    ],
  },
  {
    group: ["@connectrpc/**", "@bufbuild/**"],
    message:
      "auth ホストは契約 (@taimei-code/auth-client/consumer-api) の client で呼ぶ (src/auth.ts)。Connect の transport は使わない",
    allowedIn: [],
  },
  {
    group: ["@taimei-code/auth-client-non-production"],
    message:
      "本番以外の道具は本番の Worker (src/) に入れない。使えるのは本番以外の入口 (testing/) と e2e の試験 API の helper だけ",
    allowedIn: [
      "e2e/tests/utils/testing-auth.ts",
      "testing/__tests__/worker.test.ts",
      "testing/worker.ts",
    ],
  },
  { ...SENTRY, allowedIn: ["src/worker.ts"] },
  {
    group: ["**/feature-flags"],
    importNames: ["evaluationDetails"],
    message:
      "evaluationDetails は評価の失敗を未公開に倒さない。使えるのは、binding の答えを観測する本番以外の入口 (testing/worker.ts) だけ。ほかの file は releasedFeatures を呼ぶ",
    allowedIn: ["testing/worker.ts"],
  },
];

export const WEB_RESTRICTED_IMPORTS: readonly RestrictedImport[] = [
  {
    group: ["**/repos/**", "repos/**"],
    message:
      "repos/ は agent が読む Foldkit の source の写しで、本番の build に入らない。package (foldkit など) から import する",
    allowedIn: [],
  },
  {
    group: ["effect/persistence", "effect/persistence/**"],
    message:
      "画面の cache は Model (メモリ) だけに持つ。effect/persistence は使わない",
    allowedIn: [],
  },
  {
    group: [
      "react",
      "react/**",
      "react-dom",
      "react-dom/**",
      "@effect/atom-react",
      "@effect/atom-react/**",
      "effect/reactivity",
      "effect/reactivity/**",
      "@tanstack/react-router",
      "lucide-react",
      "@radix-ui/**",
    ],
    message:
      "Foldkit で書く file は React と Atom を使わない。状態は Model、通信は Command に置く",
    allowedIn: [],
  },
  { ...EFFECT_HTTP, allowedIn: ["web/src/shared/spa-http-client.ts"] },
  { ...SENTRY, allowedIn: [] },
  {
    group: [
      "@taimei-code/auth-client",
      "@taimei-code/auth-client/**",
      "@taimei-code/auth-client-non-production",
    ],
    message:
      "SPA (web/) は taimei-auth の SDK を import しない。CompanyId を作るのは Worker の src/auth.ts と src/lib/purge-departed.ts だけで、SPA は API の応答から受け取る",
    allowedIn: [],
  },
];

const noRestrictedImportsOf = (
  table: readonly RestrictedImport[],
): [
  "error",
  { patterns: { group: string[]; importNames?: string[]; message: string }[] },
] => [
  "error",
  {
    patterns: table.map(({ group, importNames, message }) => ({
      group: [...group],
      ...(importNames && { importNames: [...importNames] }),
      message,
    })),
  },
];

export const allowedFilesOf = (table: readonly RestrictedImport[]) => [
  ...new Set(table.flatMap(({ allowedIn }) => allowedIn)),
];

const restrictedImportOverridesOf = (
  table: readonly RestrictedImport[],
): readonly OxlintOverride[] =>
  allowedFilesOf(table).map((file) => ({
    files: [file],
    rules: {
      "no-restricted-imports": noRestrictedImportsOf(
        table.filter(({ allowedIn }) => !allowedIn.includes(file)),
      ),
    },
  }));

const FOLDKIT: RestrictedImport = {
  group: ["foldkit", "foldkit/**", "@foldkit/**"],
  message:
    "Foldkit の画面と effect/ui の画面が共有する file と、入口は、Foldkit を import しない (#756)",
  allowedIn: [],
};

export const FOLDKIT_FREE_FILES = [
  "web/src/app/runtime-for-path.ts",
  "web/src/dashboard/async-data.ts",
  "web/src/dashboard/cache-slot.ts",
  "web/src/dashboard/level.ts",
  "web/src/dashboard/skill-matrix.ts",
  "web/src/main.ts",
  "web/src/privacy/facts.ts",
  "web/src/shared/crash-message.ts",
  "web/src/shared/early-fetch.ts",
  "web/src/shared/failure-message.ts",
  "web/src/shared/leave-spa.ts",
  "web/src/shared/sign-in-path.ts",
  "web/src/shared/spa-http-client.ts",
  "web/src/shared/ui/class-names.ts",
];

const foldkitFreeOverrides = (): readonly OxlintOverride[] =>
  FOLDKIT_FREE_FILES.map((file) => ({
    files: [file],
    rules: {
      "no-restricted-imports": noRestrictedImportsOf([
        ...WEB_RESTRICTED_IMPORTS.filter(
          ({ allowedIn }) => !allowedIn.includes(file),
        ),
        FOLDKIT,
      ]),
    },
  }));

const STORAGE_MESSAGE =
  "web は browser の storage を使わない。画面の cache は Model (メモリ) だけに持つ";

const WEB_STORAGE_GLOBALS = [
  "localStorage",
  "sessionStorage",
  "indexedDB",
  "caches",
  "cookieStore",
];

const WEB_STORAGE_PROPERTIES = [
  { object: "document", property: "cookie" },
  { property: "localStorage" },
  { property: "sessionStorage" },
  { property: "indexedDB" },
  { property: "cookieStore" },
  { object: "window", property: "caches" },
  { object: "globalThis", property: "caches" },
  { object: "self", property: "caches" },
];

const FEATURE_FLAG_METHODS = ["Boolean", "String", "Number", "Object"].flatMap(
  (type) =>
    ["Value", "Details"].map((answer) => ({
      property: `get${type}${answer}`,
      message:
        "フィーチャーフラグの binding の method を呼ぶのは src/feature-flags.ts だけ。ほかの file は src/feature-flags.ts の releasedFeatures を呼ぶ (失敗を未公開に倒す所を 1 つにする)",
    })),
);

const NON_WEB = { files: ["**"], excludeFiles: ["web/**"] };

const SOURCE_DIRECTORIES_OUTSIDE_WEB = [
  "db/**",
  "src/**",
  "infra/**",
  "testing/**",
  "scripts/**",
  "lint/**",
];

const rootedInWeb = (glob: string) => `web/${glob}`;

type Severity = "error" | "warn" | "off";

const severityOf = (level: string): Severity => {
  if (level === "error" || level === "warn" || level === "off") {
    return level;
  }
  throw new Error(`unknown severity in recommended.json: ${level}`);
};

const severitiesOf = (
  rules: Readonly<Record<string, string>>,
): Record<string, Severity> =>
  Object.fromEntries(
    Object.entries(rules).map(([rule, level]) => [rule, severityOf(level)]),
  );

const foldkitOverrides = (): readonly OxlintOverride[] => [
  { files: ["web/**"], rules: severitiesOf(recommended.rules) },
  ...recommended.overrides.map((override) => ({
    files: override.files.map(rootedInWeb),
    ...("excludeFiles" in override
      ? { excludeFiles: override.excludeFiles.map(rootedInWeb) }
      : {}),
    rules: severitiesOf(override.rules),
  })),
];

export default defineConfig({
  plugins: ["typescript", "unicorn", "oxc", "import"],
  jsPlugins: [
    { name: "taimei", specifier: "./lint/oxlint-plugin.mts" },
    { name: "foldkit", specifier: "@foldkit/oxlint-plugin" },
  ],
  categories: { correctness: "error" },
  ignorePatterns: ["repos/**", ".claude/**"],
  rules: {
    curly: ["error", "all"],
    "no-var": "error",
    "prefer-const": "error",
    "prefer-rest-params": "error",
    "no-array-constructor": "error",
    "import/no-commonjs": "error",
    "typescript/no-explicit-any": "error",
    "typescript/no-namespace": "error",
    "typescript/no-unnecessary-type-constraint": "error",
    "no-unused-vars": [
      "error",
      {
        argsIgnorePattern: "^_",
        varsIgnorePattern: "^_",
        caughtErrorsIgnorePattern: "^_",
        ignoreRestSiblings: true,
      },
    ],
    "taimei/no-switch": "error",
    "taimei/disable-directive-names-rule-and-reason": "error",
    "no-restricted-imports": noRestrictedImportsOf(
      OUTSIDE_WEB_RESTRICTED_IMPORTS,
    ),
  },
  overrides: [
    ...foldkitOverrides(),
    {
      ...NON_WEB,
      rules: {
        "taimei/no-brand-cast": "error",
        "taimei/no-local-company-id-brand": "error",
      },
    },
    ...restrictedImportOverridesOf(OUTSIDE_WEB_RESTRICTED_IMPORTS),
    {
      files: SOURCE_DIRECTORIES_OUTSIDE_WEB,
      excludeFiles: ["**/__tests__/**"],
      rules: {
        "taimei/no-code-comment-outside-web": "error",
      },
    },
    {
      files: ["web/**"],
      rules: {
        "no-restricted-imports": noRestrictedImportsOf(WEB_RESTRICTED_IMPORTS),
        "taimei/no-code-comment": "error",
      },
    },
    ...restrictedImportOverridesOf(WEB_RESTRICTED_IMPORTS),
    ...foldkitFreeOverrides(),
    {
      files: ["web/**"],
      excludeFiles: ["web/src/**/__tests__/**"],
      rules: {
        "taimei/no-effect-run-in-web": "error",
        "taimei/no-browser-global-outside-command": "error",
        "taimei/no-raw-form-element": "error",
        "taimei/no-raw-svg-element": "error",
        "taimei/no-direct-application-start": "error",
        "taimei/leave-spa-only-in-leave-spa": "error",
        "taimei/leave-spa-import-only-in-app": "error",
        "taimei/spa-http-client-only-in-foldkit-files": "error",
        "taimei/cause-lookup-only-in-failure-message": "error",
        "taimei/mutation-endpoint-only-in-mutation-module": "error",
        "taimei/mutation-start-only-through-submit": "error",
        "typescript/consistent-type-assertions": [
          "error",
          { assertionStyle: "never" },
        ],
        "taimei/no-timer-in-web": "error",
        "no-restricted-globals": [
          "error",
          ...WEB_STORAGE_GLOBALS.map((name) => ({
            name,
            message: STORAGE_MESSAGE,
          })),
        ],
        "no-restricted-properties": [
          "error",
          ...WEB_STORAGE_PROPERTIES.map((restriction) => ({
            ...restriction,
            message: STORAGE_MESSAGE,
          })),
        ],
      },
    },
    {
      files: ["**/__tests__/**", "**/*.test.ts", "**/*.spec.ts", "e2e/**"],
      rules: { "typescript/no-explicit-any": "off" },
    },
    {
      files: ["**/src/**", "**/db/**"],
      excludeFiles: ["web/**", "**/__tests__/**", "**/db/scoped.ts"],
      rules: { "taimei/company-filter-only": "error" },
    },
    {
      files: ["**/src/**", "**/db/**"],
      excludeFiles: [
        "web/**",
        "**/__tests__/**",
        "**/src/auth.ts",
        "**/src/lib/purge-departed.ts",
      ],
      rules: { "taimei/company-id-from-session-or-db": "error" },
    },
    {
      files: ["**/__tests__/**"],
      excludeFiles: ["web/**", "**/__tests__/db/test-db.ts"],
      rules: { "taimei/test-db-through-app-role": "error" },
    },
    {
      files: ["**/__tests__/**"],
      excludeFiles: ["web/**"],
      rules: { "taimei/no-superuser-tx-as-app-db": "error" },
    },
    {
      files: ["**/src/**", "**/db/**"],
      excludeFiles: ["web/**"],
      rules: { "taimei/no-repository-layer": "error" },
    },
    {
      files: ["**/src/**", "**/db/**"],
      excludeFiles: ["web/**", "**/__tests__/**", "**/src/lib/report-error.ts"],
      rules: { "taimei/report-through-report-error": "error" },
    },
    {
      files: ["src/**", "testing/**"],
      excludeFiles: ["**/__tests__/**", "src/feature-flags.ts"],
      rules: { "taimei/feature-flags-binding-only-in-feature-flags": "error" },
    },
    {
      ...NON_WEB,
      excludeFiles: [
        ...NON_WEB.excludeFiles,
        "**/__tests__/**",
        "src/feature-flags.ts",
      ],
      rules: {
        "no-restricted-properties": ["error", ...FEATURE_FLAG_METHODS],
      },
    },
    {
      files: ["web/src/shared/ui/**"],
      rules: { "taimei/no-raw-form-element": "off" },
    },
    {
      files: ["web/src/app/start-application.ts"],
      rules: { "taimei/no-direct-application-start": "off" },
    },
    {
      files: ["web/prerender.ts"],
      rules: { "taimei/no-effect-run-in-web": "off" },
    },
    {
      files: ["web/src/main.ts"],
      rules: { "taimei/no-browser-global-outside-command": "off" },
    },
    {
      files: ["web/src/app/*/entry.ts"],
      rules: {
        "taimei/no-browser-global-outside-command": "off",
        "taimei/spa-http-client-only-in-foldkit-files": "off",
      },
    },
    {
      files: ["web/src/app/**"],
      rules: { "taimei/leave-spa-import-only-in-app": "off" },
    },
    {
      files: ["web/src/shared/leave-spa.ts"],
      rules: {
        "taimei/no-browser-global-outside-command": "off",
        "taimei/leave-spa-only-in-leave-spa": "off",
      },
    },
    {
      files: ["web/src/shared/failure-message.ts"],
      rules: { "taimei/cause-lookup-only-in-failure-message": "off" },
    },
    {
      files: ["web/src/dashboard/mutation.ts"],
      rules: {
        "taimei/mutation-endpoint-only-in-mutation-module": "off",
        "taimei/mutation-start-only-through-submit": "off",
      },
    },
    {
      files: ["web/src/shared/ui/icon-view.ts"],
      rules: { "taimei/no-raw-svg-element": "off" },
    },
  ],
});
