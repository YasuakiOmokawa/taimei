import { expect, it } from "vitest";
import {
  allowedFilesOf,
  isAllowedIn,
  OUTSIDE_WEB_RESTRICTED_IMPORTS,
  type RestrictedImport,
  WEB_SRC_RESTRICTED_IMPORTS,
} from "../../oxlint.config.mjs";
import { FEATURE_FLAGS_BINDING } from "../../src/feature-flags";
import {
  oxlintDiagnosticsByFile,
  oxlintLinesByFile,
  sortedLines,
} from "./oxlint-fixture";

type ScopedRule = {
  readonly name: string;
  readonly code: string;
  readonly remedy: string;
  readonly source: string;
  readonly violatingLines: readonly number[];
  readonly flaggedPaths: readonly string[];
  readonly exemptPaths: readonly string[];
};

const OUTSIDE_WEB_PATHS = [
  "src/lib/probe.ts",
  "src/__tests__/probe.ts",
  "e2e/tests/probe.ts",
  "scripts/probe.ts",
];

const NEW_TREE_PATHS = ["web/src/probe.ts", "web/src/__tests__/probe.ts"];

const OLD_TREE_PATHS = [
  "web/foldkit/probe.ts",
  "web/foldkit/__tests__/probe.ts",
];

const WEB_PATHS = [...NEW_TREE_PATHS, ...OLD_TREE_PATHS];

const NON_WEB_PATHS = [...OUTSIDE_WEB_PATHS, "db/probe.ts"];

const ALL_PATHS = [...NON_WEB_PATHS, ...WEB_PATHS];

const lines = (...sourceLines: readonly string[]) =>
  `${sourceLines.join("\n")}\n`;

const COMMENT_SOURCE = lines(
  "// oxlint-disable-next-line no-var -- 理由",
  "var named = 1;",
  "/* oxlint-disable-next-line no-var -- 理由 */",
  "var blockDirective = 1;",
  "// 説明のコメント",
  "export { named, blockDirective };",
  "/** @effect-leakable-service */",
  "// ponytail: 近道とその限界を残す印",
  "export const shortcut = 1; // shortcut: 行末の近道の印",
);

const SCOPED_RULES: readonly ScopedRule[] = [
  {
    name: "switch を書く",
    code: "taimei(no-switch)",
    remedy: "Match.valueTags",
    source: lines(
      "export const tagged = (tag: string) => { switch (tag) { default: return 1; } };",
      "export const ternary = (tag: string) => (tag ? 1 : 2);",
    ),
    violatingLines: [1],
    flaggedPaths: ["src/probe.ts", "e2e/probe.ts", "web/src/probe.ts"],
    exemptPaths: [],
  },
  {
    name: "no-restricted-imports を directive で外す",
    code: "taimei(disable-directive-names-rule-and-reason)",
    remedy: "allowedIn",
    source: lines(
      "// oxlint-disable-next-line no-restricted-imports -- 理由",
      'import * as Sentry from "@sentry/cloudflare";',
      "// oxlint-disable-next-line no-var, no-restricted-imports -- 理由",
      'import * as Other from "@sentry/cloudflare";',
      "// oxlint-disable-next-line no-var -- 理由",
      "var kept = 1;",
      "// oxlint-disable-next-line eslint/no-restricted-imports -- 理由",
      'import * as Aliased from "@sentry/cloudflare";',
      "export { Sentry, Other, kept, Aliased };",
    ),
    violatingLines: [1, 3, 7],
    flaggedPaths: ALL_PATHS,
    exemptPaths: [],
  },
  {
    name: "lint の例外の書き方を見る rule 自身を directive で外し、その下で no-restricted-imports を外す",
    code: "taimei(disable-directive-names-rule-and-reason)",
    remedy: "directive で外さない",
    source: lines(
      "// oxlint-disable-next-line taimei/disable-directive-names-rule-and-reason -- 理由",
      "// oxlint-disable-next-line no-restricted-imports -- 理由",
      'import * as Stacked from "@sentry/cloudflare";',
      "export { Stacked };",
    ),
    violatingLines: [1],
    flaggedPaths: ALL_PATHS,
    exemptPaths: [],
  },
  {
    name: "lint の例外を rule か理由を省くか、行でない範囲で書く",
    code: "taimei(disable-directive-names-rule-and-reason)",
    remedy: "oxlint-disable-next-line <rule> -- <理由>",
    source: lines(
      "// oxlint-disable-next-line no-var -- 理由",
      "var named = 1;",
      "// oxlint-disable-next-line no-var",
      "var reasonless = 1;",
      "/* oxlint-disable-next-line no-var -- 理由 */",
      "var blockComment = 1;",
      "// oxlint-disable no-var",
      "var ranged = 1;",
      "// oxlint-enable no-var",
      "var trailing = 1; // oxlint-disable-next-line no-var -- 理由",
      "var afterTrailing = 1;",
      "// oxlint-disable-next-line no-var, -- -- 理由",
      "var dashed = 1;",
      "export { named, reasonless, blockComment, ranged, trailing, afterTrailing, dashed };",
    ),
    violatingLines: [3, 5, 7, 9, 10, 12],
    flaggedPaths: ALL_PATHS,
    exemptPaths: [],
  },
  {
    name: "Foldkit の画面の規則に当たる書き方 (module の let と、server で使えない global)",
    code: "foldkit(",
    remedy: "Model",
    source: lines(
      "export let counter = 0;",
      "export const here = () => window.location.href;",
    ),
    violatingLines: [1],
    flaggedPaths: [
      "web/foldkit/probe.ts",
      "web/foldkit/dashboard/pages/Probe.ts",
    ],
    exemptPaths: [
      "web/src/probe.ts",
      "web/foldkit/probe.test.ts",
      "src/probe.ts",
      "src/server/probe.ts",
      "scripts/prerender.ts",
      "src/app/probe/entry.ts",
    ],
  },
  {
    name: "id の brand を as で作る",
    code: "taimei(no-brand-cast)",
    remedy: "db/ids.ts",
    source: lines(
      "export const branded = value as CompanyId;",
      "export const plain = value as string;",
      'export const quoted = "as CompanyId" as string;',
      "export const chained = value as unknown as CompanyId;",
    ),
    violatingLines: [1, 4],
    flaggedPaths: OUTSIDE_WEB_PATHS,
    exemptPaths: WEB_PATHS,
  },
  {
    name: "事業所 id の brand を作る",
    code: "taimei(no-local-company-id-brand)",
    remedy: "@taimei-code/auth-client/consumer-api",
    source: lines(
      'export const CompanyId = Schema.String.pipe(Schema.brand("CompanyId"));',
      'export const TeamId = Schema.String.pipe(Schema.brand("TeamId"));',
    ),
    violatingLines: [1],
    flaggedPaths: OUTSIDE_WEB_PATHS,
    exemptPaths: WEB_PATHS,
  },
  {
    name: "eq(<表>.companyId, …) を直に書く",
    code: "taimei(company-filter-only)",
    remedy: "companyFilter",
    source: lines(
      "export const filter = (t: Table, id: string) => eq(t.companyId, id);",
      "export const byName = (t: Table, name: string) => eq(t.name, name);",
      "export const optional = (t: Table | undefined, id: string) => eq(t?.companyId, id);",
    ),
    violatingLines: [1, 3],
    flaggedPaths: [
      "src/services/probe.ts",
      "db/probe.ts",
      "e2e/db/probe.ts",
      "nested/src/probe.ts",
    ],
    exemptPaths: [
      "src/__tests__/probe.ts",
      "db/__tests__/probe.ts",
      "db/scoped.ts",
      "src/db/scoped.ts",
      "web/src/probe.ts",
      "scripts/probe.ts",
      "e2e/tests/probe.ts",
    ],
  },
  {
    name: "CompanyId の make 系と、CompanyId だけを引数に取る呼び出しを書く",
    code: "taimei(company-id-from-session-or-db)",
    remedy: "src/auth.ts",
    source: lines(
      'export const made = CompanyId.make("x");',
      'export const decoded = Schema.decodeUnknownSync(CompanyId)("x");',
      "export const constructed = new Holder(CompanyId);",
      "export const withOther = pair(CompanyId, 1);",
    ),
    violatingLines: [1, 2, 3],
    flaggedPaths: ["src/services/probe.ts", "db/probe.ts", "db/auth.ts"],
    exemptPaths: [
      "src/__tests__/probe.ts",
      "src/auth.ts",
      "nested/src/auth.ts",
      "src/lib/purge-departed.ts",
      "web/src/probe.ts",
      "scripts/probe.ts",
    ],
  },
  {
    name: "試験で Service の Db に superuser の tx を渡す",
    code: "taimei(test-db-through-app-role)",
    remedy: "asAppRole",
    source: lines(
      "export const provided = Effect.provideService(Db, tx);",
      "export const layer = Layer.succeed(ReadDb, tx);",
      "export const other = Layer.succeed(Clock, tx);",
    ),
    violatingLines: [1, 2],
    flaggedPaths: [
      "src/services/__tests__/probe.ts",
      "db/__tests__/probe.ts",
      "e2e/__tests__/probe.ts",
    ],
    exemptPaths: [
      "src/services/__tests__/db/test-db.ts",
      "nested/__tests__/db/test-db.ts",
      "src/services/probe.ts",
      "web/src/__tests__/probe.ts",
    ],
  },
  {
    name: "試験でアプリのコードに { db: tx } を渡す",
    code: "taimei(no-superuser-tx-as-app-db)",
    remedy: "asAppRole",
    source: lines(
      "export const run = () => purge({ db: tx });",
      "export const ok = () => purge({ db });",
      "export const computed = () => purge({ [db]: tx });",
    ),
    violatingLines: [1],
    flaggedPaths: ["src/__tests__/probe.ts", "db/__tests__/probe.ts"],
    exemptPaths: ["src/probe.ts", "web/src/__tests__/probe.ts"],
  },
  {
    name: "Repository の名前の値を宣言する",
    code: "taimei(no-repository-layer)",
    remedy: "Repository 層は作らない",
    source: lines(
      "export class TeamRepository {}",
      "export const skillRepositories = [];",
      "export enum Repositories {}",
      "export interface TeamRepositoryShape {}",
    ),
    violatingLines: [1, 2, 3],
    flaggedPaths: [
      "src/services/probe.ts",
      "db/probe.ts",
      "src/__tests__/probe.ts",
      "e2e/db/probe.ts",
    ],
    exemptPaths: ["web/src/probe.ts", "scripts/probe.ts", "e2e/tests/probe.ts"],
  },
  {
    name: "console.error・console.warn を呼ぶ",
    code: "taimei(report-through-report-error)",
    remedy: "reportError",
    source: lines(
      'console.error("failed", cause);',
      'console.warn("slow");',
      'console.log("progress");',
    ),
    violatingLines: [1, 2],
    flaggedPaths: ["src/probe.ts", "db/probe.ts"],
    exemptPaths: [
      "src/__tests__/probe.ts",
      "db/__tests__/probe.ts",
      "src/lib/report-error.ts",
      "web/src/probe.ts",
      "scripts/probe.ts",
      "testing/probe.ts",
    ],
  },
  {
    name: "フィーチャーフラグの binding を読む",
    code: "taimei(feature-flags-binding-only-in-feature-flags)",
    remedy: "src/feature-flags.ts",
    source: lines(
      `export const byName = (env: Env) => env.${FEATURE_FLAGS_BINDING};`,
      `export const byLiteral = (env: Env) => env["${FEATURE_FLAGS_BINDING}"];`,
      "export const byConstant = (env: Env) => env[FEATURE_FLAGS_BINDING];",
      `export const taken = ({ ${FEATURE_FLAGS_BINDING}: flags }: Env) => flags;`,
      "export const takenByConstant = ({ [FEATURE_FLAGS_BINDING]: flags }: Env) => flags;",
      'import { FEATURE_FLAGS_BINDING as KEY } from "./feature-flags";',
      "export const byAlias = (env: Env) => env[KEY];",
      'import * as flags from "./feature-flags";',
      "export const byNamespace = (env: Env) => env[flags.FEATURE_FLAGS_BINDING];",
      `export const byTemplate = (env: Env) => env[\`${FEATURE_FLAGS_BINDING}\`];`,
      'import { FEATURE_FLAGS_BINDING } from "./feature-flags";',
      "export const replaced = (env: Env) => ({ ...env, [FEATURE_FLAGS_BINDING]: fake });",
      "export const other = (env: Env) => env.AUTH_URL;",
    ),
    violatingLines: [1, 2, 3, 4, 5, 6, 9, 10],
    flaggedPaths: ["src/probe.ts", "src/services/probe.ts", "testing/probe.ts"],
    exemptPaths: [
      "src/feature-flags.ts",
      "src/__tests__/probe.ts",
      "testing/__tests__/probe.ts",
    ],
  },
  {
    name: "フィーチャーフラグの binding の method を呼ぶ",
    code: "eslint(no-restricted-properties)",
    remedy: "releasedFeatures",
    source: lines(
      'export const called = (flags: Flags) => flags.getBooleanDetails("a", false, {});',
      'export const byLiteral = (flags: Flags) => flags["getBooleanDetails"];',
      "export const byTemplate = (flags: Flags) => flags[`getStringValue`];",
      "export const optional = (flags?: Flags) => flags?.getObjectDetails;",
      "export const taken = ({ getBooleanValue }: Flags) => getBooleanValue;",
      "export const renamed = ({ getNumberValue: read }: Flags) => read;",
      "export const answering = { getBooleanDetails: async () => ({ value: true }) };",
      'export const other = (headers: Headers) => headers.get("a");',
    ),
    violatingLines: [1, 2, 3, 4, 5, 6],
    flaggedPaths: [
      "src/probe.ts",
      "src/services/probe.ts",
      "testing/probe.ts",
      "testing/feature-flags.ts",
      "db/probe.ts",
    ],
    exemptPaths: [
      "src/feature-flags.ts",
      "src/__tests__/probe.ts",
      "testing/__tests__/probe.ts",
    ],
  },
  {
    name: "失敗を未公開に倒さない evaluationDetails を import する",
    code: "eslint(no-restricted-imports)",
    remedy: "releasedFeatures",
    source: lines(
      'import { evaluationDetails } from "@/src/feature-flags";',
      'import { evaluationDetails as renamed } from "../feature-flags";',
      'import { evaluationDetails as sibling } from "./feature-flags";',
      'import * as flags from "./feature-flags";',
      'export { evaluationDetails } from "./feature-flags";',
      'import { releasedFeatures } from "./feature-flags";',
    ),
    violatingLines: [1, 2, 3, 4, 5],
    flaggedPaths: [...NON_WEB_PATHS, "testing/probe.ts"],
    exemptPaths: ["testing/worker.ts"],
  },
  {
    name: "db/drizzle/pool と ./pool を import する",
    code: "eslint(no-restricted-imports)",
    remedy: "Worker の入口 (src/worker.ts) と db/drizzle/client.ts",
    source: lines(
      'import { openPool } from "../drizzle/pool";',
      'import { siblingPool } from "./pool";',
      'import { parentPool } from "../pool";',
    ),
    violatingLines: [1, 2],
    flaggedPaths: NON_WEB_PATHS,
    exemptPaths: WEB_PATHS,
  },
  {
    name: "db/drizzle/client を import・動的 import・型の import する",
    code: "eslint(no-restricted-imports)",
    remedy: "Service の実行口",
    source: lines(
      'import { db } from "@/db/drizzle/client";',
      'export const lazy = () => import("../drizzle/client");',
      'import type { Client } from "../drizzle/client";',
      'import { nearClient } from "./client";',
    ),
    violatingLines: [1, 2, 3],
    flaggedPaths: NON_WEB_PATHS,
    exemptPaths: WEB_PATHS,
  },
  {
    name: "effect/http を import する",
    code: "eslint(no-restricted-imports)",
    remedy: "src/spa-http-api.ts",
    source: lines(
      'import { HttpClient } from "effect/http";',
      'import { Schema } from "effect";',
    ),
    violatingLines: [1],
    flaggedPaths: ALL_PATHS,
    exemptPaths: [],
  },
  {
    name: "Connect の transport と @bufbuild を import する",
    code: "eslint(no-restricted-imports)",
    remedy: "src/auth.ts",
    source: lines(
      'import { createConnectTransport } from "@connectrpc/connect-web";',
      'import { toBinary } from "@bufbuild/protobuf";',
      'import { fromWire } from "@bufbuild/protobuf/wire";',
      'import { codec } from "@connectrpc/connect-web/deep/x";',
      'import { Schema } from "effect";',
    ),
    violatingLines: [1, 2, 3, 4],
    flaggedPaths: NON_WEB_PATHS,
    exemptPaths: WEB_PATHS,
  },
  {
    name: "本番以外の auth-client を import する",
    code: "eslint(no-restricted-imports)",
    remedy: "本番以外の入口 (testing/)",
    source: lines(
      'import { testingAuth } from "@taimei-code/auth-client-non-production";',
      'import { Schema } from "effect";',
    ),
    violatingLines: [1],
    flaggedPaths: NON_WEB_PATHS,
    exemptPaths: [],
  },
  {
    name: "Sentry の SDK を import・動的 import・再 export する",
    code: "eslint(no-restricted-imports)",
    remedy: "reportError",
    source: lines(
      'import * as Sentry from "@sentry/cloudflare";',
      'export const lazy = () => import("@sentry/cloudflare");',
      'export { captureException } from "@sentry/cloudflare";',
      'import { Handler } from "@sentry/cloudflare/x";',
      'import { Deep } from "@sentry/cloudflare/x/y";',
      'import { Schema } from "effect";',
    ),
    violatingLines: [1, 2, 3, 4, 5],
    flaggedPaths: ALL_PATHS,
    exemptPaths: [],
  },
  {
    name: "web で repos/ を import する",
    code: "eslint(no-restricted-imports)",
    remedy: "package (foldkit など) から import する",
    source: lines(
      'import { Repo } from "../../repos/probe";',
      'import { Schema } from "effect";',
    ),
    violatingLines: [1],
    flaggedPaths: WEB_PATHS,
    exemptPaths: NON_WEB_PATHS,
  },
  {
    name: "web で effect/reactivity・Radix・effect/persistence を import する (深い subpath を含む)",
    code: "eslint(no-restricted-imports)",
    remedy: "Model",
    source: lines(
      'import { Registry } from "effect/reactivity/x/y";',
      'import { Dialog } from "@radix-ui/react-dialog/x";',
      'import { Persisted } from "effect/persistence/x/y";',
      'import { Schema } from "effect";',
    ),
    violatingLines: [1, 2, 3],
    flaggedPaths: WEB_PATHS,
    exemptPaths: NON_WEB_PATHS,
  },
  {
    name: "web で taimei-auth の SDK を import する (深い subpath と、本番以外の道具を含む)",
    code: "eslint(no-restricted-imports)",
    remedy: "API の応答から受け取る",
    source: lines(
      'import { ConsumerApi } from "@taimei-code/auth-client/consumer-api/x";',
      'import { testingAuth } from "@taimei-code/auth-client-non-production";',
      'import { Schema } from "effect";',
    ),
    violatingLines: [1, 2],
    flaggedPaths: WEB_PATHS,
    exemptPaths: [],
  },
  {
    name: "web/src/ で Foldkit の package を import する",
    code: "eslint(no-restricted-imports)",
    remedy: "web/foldkit/",
    source: lines(
      'import { Command } from "foldkit";',
      'import type { Html } from "foldkit/html";',
      'import * as Button from "@foldkit/ui/button";',
      'import { Schema } from "effect";',
    ),
    violatingLines: [1, 2, 3],
    flaggedPaths: [
      ...NEW_TREE_PATHS,
      "web/src/main.ts",
      "web/src/shared/spa-http-client.ts",
      "web/prerender.ts",
    ],
    exemptPaths: OLD_TREE_PATHS,
  },
  {
    name: "web/src/ で凍結した旧い画面を import する",
    code: "eslint(no-restricted-imports)",
    remedy: "web/src/main.ts",
    source: lines(
      'import { view } from "../foldkit/app/public/main";',
      'export const lazy = () => import("../foldkit/app/public/entry");',
      'import type { Model } from "../../foldkit/app/public/main";',
      'import { brandView } from "@/web/foldkit/shared/ui/brand-view";',
      'import { besidePrerender } from "./foldkit/prerender";',
      'import { applicationForPath } from "./app/application-for-path";',
    ),
    violatingLines: [1, 2, 3, 4, 5],
    flaggedPaths: [
      ...NEW_TREE_PATHS,
      "web/src/shared/spa-http-client.ts",
      "web/prerender.ts",
    ],
    exemptPaths: ["web/src/main.ts", ...OLD_TREE_PATHS],
  },
  {
    name: "web/foldkit/ で effect/ui を import する",
    code: "eslint(no-restricted-imports)",
    remedy: "web/src/ に書く",
    source: lines(
      'import { Command } from "effect/ui";',
      'import { Html } from "effect/ui/html";',
      'import type { View } from "effect/ui";',
      'export const lazy = () => import("effect/ui/kit");',
      'import { Schema } from "effect";',
    ),
    violatingLines: [1, 2, 3, 4],
    flaggedPaths: OLD_TREE_PATHS,
    exemptPaths: NEW_TREE_PATHS,
  },
  {
    name: "effect/ui の入口の下の file を直に import する",
    code: "eslint(no-restricted-imports)",
    remedy: "から名前で import する",
    source: lines(
      'import { make } from "effect/ui/Route";',
      'import * as Command from "effect/ui/Command";',
      'import { mount } from "effect/ui/html/BrowserHost";',
      'import { Button } from "effect/ui/kit/Button";',
      'import { make as makeStory } from "effect/ui/testing/Story";',
      'import { make as makeScene } from "effect/ui/html/testing/HtmlScene";',
      'import { Command as Allowed } from "effect/ui";',
      'import { Html } from "effect/ui/html";',
      'import { Dialog } from "effect/ui/kit";',
    ),
    violatingLines: [1, 2, 3, 4, 5, 6],
    flaggedPaths: [
      ...NEW_TREE_PATHS,
      "web/src/app/public/entry.ts",
      "web/src/app/public/route.ts",
      "web/src/shared/ui/button-view.ts",
      "web/prerender.ts",
    ],
    exemptPaths: [],
  },
  {
    name: "web/src/ の試験でない file で、試験の helper を import する",
    code: "eslint(no-restricted-imports)",
    remedy: "試験 (web/src/**/__tests__/**) だけ",
    source: lines(
      'import { runScoped } from "../../shared/__tests__/effect-ui-runners";',
      'import { SpaApi } from "../../../src/spa-contract";',
    ),
    violatingLines: [1],
    flaggedPaths: [
      "web/src/probe.ts",
      "web/src/privacy/pages/Privacy.ts",
      "web/src/app/public/entry.ts",
    ],
    exemptPaths: ["web/src/privacy/__tests__/probe.ts"],
  },
  {
    name: "effect/ui の試験の道具を import する",
    code: "eslint(no-restricted-imports)",
    remedy: "試験 (web/src/**/__tests__/**)",
    source: lines(
      'import { Story } from "effect/ui/testing";',
      'import { HtmlScene } from "effect/ui/html/testing";',
      'import { Schema } from "effect";',
    ),
    violatingLines: [1, 2],
    flaggedPaths: ["web/src/probe.ts", "web/src/app/public/entry.ts"],
    exemptPaths: [
      "web/src/__tests__/probe.ts",
      "web/src/shared/ui/__tests__/probe.test.ts",
    ],
  },
  {
    name: "effect/ui の試験を helper を通さずに走らせる",
    code: "taimei(effect-ui-test-runs-through-runners)",
    remedy: "runScoped (Story・Scene) か runOnTestHost (Play)",
    source: lines(
      'import { HtmlScene } from "effect/ui/html/testing";',
      "export const byStoryStart = () => Story.start(Todo, {});",
      "export const bySceneStart = () => Scene.start(Todo, {});",
      "export const byHtmlSceneStart = () => HtmlScene.start(Todo, {});",
      "export const byRunPromise = () => Effect.runPromise(HtmlScene.make(Todo, {}));",
      "export const byRunSync = () => Effect.runSync(Effect.void);",
      "export const byInnerScope = () => runScoped(Effect.scoped(HtmlScene.make(Todo, {})));",
      "export const byRunner = () => runScoped(HtmlScene.make(Todo, {}));",
    ),
    violatingLines: [2, 3, 4, 5, 6, 7],
    flaggedPaths: [
      "web/src/__tests__/probe.ts",
      "web/src/shared/ui/__tests__/probe.test.ts",
    ],
    exemptPaths: ["web/src/shared/__tests__/effect-ui-runners.ts"],
  },
  {
    name: "effect/ui/testing の Story を helper を通さずに走らせる",
    code: "taimei(effect-ui-test-runs-through-runners)",
    remedy: "runScoped (Story・Scene) か runOnTestHost (Play)",
    source: lines(
      'import { Story } from "effect/ui/testing";',
      "export const start = () => Story.start(Todo, {});",
    ),
    violatingLines: [2],
    flaggedPaths: ["web/src/__tests__/probe.ts"],
    exemptPaths: ["web/src/shared/__tests__/effect-ui-runners.ts"],
  },
  {
    name: "effect/ui の試験の道具を値で import しない試験で Effect を走らせる",
    code: "taimei(effect-ui-test-runs-through-runners)",
    remedy: "",
    source: lines(
      'import { Command } from "effect/ui";',
      'import type { TestHost } from "effect/ui/testing";',
      "export const run = () => Effect.runPromise(Effect.void);",
    ),
    violatingLines: [],
    flaggedPaths: [],
    exemptPaths: ["web/src/__tests__/probe.ts"],
  },
  {
    name: "application を描く BrowserHost を import する",
    code: "eslint(no-restricted-imports)",
    remedy: "web/src/app/*/entry.ts",
    source: lines(
      'import { BrowserHost as Aliased } from "effect/ui/html";',
      'import { Html } from "effect/ui/html";',
    ),
    violatingLines: [1],
    flaggedPaths: [
      ...NEW_TREE_PATHS,
      "web/src/main.ts",
      "web/src/app/public/main.ts",
      "web/src/app/started-in-root.ts",
      "web/prerender.ts",
    ],
    exemptPaths: ["web/src/app/public/entry.ts"],
  },
  {
    name: "URL を route に読む BrowserRouter を import する",
    code: "eslint(no-restricted-imports)",
    remedy: "startedInRoot に routes を渡す",
    source: lines(
      'import { BrowserRouter as Aliased } from "effect/ui/html";',
      'import { Html } from "effect/ui/html";',
    ),
    violatingLines: [1],
    flaggedPaths: [
      ...NEW_TREE_PATHS,
      "web/src/main.ts",
      "web/src/app/public/entry.ts",
      "web/prerender.ts",
    ],
    exemptPaths: ["web/src/app/started-in-root.ts"],
  },
  {
    name: "HTML を書き出す HtmlServer を import する",
    code: "eslint(no-restricted-imports)",
    remedy: "web/prerender.ts",
    source: lines(
      'import { HtmlServer } from "effect/ui/html";',
      'import { Html } from "effect/ui/html";',
    ),
    violatingLines: [1],
    flaggedPaths: [...NEW_TREE_PATHS, "web/src/app/public/entry.ts"],
    exemptPaths: ["web/prerender.ts"],
  },
  {
    name: "prerender した HTML を引き継ぐ HtmlHydrate を import する",
    code: "eslint(no-restricted-imports)",
    remedy: "#root を空にしてから BrowserHost.mount で描く",
    source: lines(
      'import { HtmlHydrate } from "effect/ui/html";',
      'import { Html } from "effect/ui/html";',
    ),
    violatingLines: [1],
    flaggedPaths: [
      ...NEW_TREE_PATHS,
      "web/src/app/public/entry.ts",
      "web/prerender.ts",
    ],
    exemptPaths: [],
  },
  {
    name: "effect/ui の Query・QueryPersistence・UiAtom・UiHttpApi・UiRpc を、名前か namespace か再 export で import する",
    code: "eslint(no-restricted-imports)",
    remedy: "application の Model",
    source: lines(
      'import { Query } from "effect/ui";',
      'import { QueryPersistence } from "effect/ui";',
      'import { UiAtom } from "effect/ui";',
      'import { UiHttpApi } from "effect/ui";',
      'import { UiRpc } from "effect/ui";',
      'export { Query as Renamed } from "effect/ui";',
      'import { Command, UiSchema } from "effect/ui";',
    ),
    violatingLines: [1, 2, 3, 4, 5, 6],
    flaggedPaths: [
      ...NEW_TREE_PATHS,
      "web/src/app/dashboard/entry.ts",
      "web/src/app/dashboard/route.ts",
    ],
    exemptPaths: [],
  },
  {
    name: "effect/ui の Route を import する",
    code: "eslint(no-restricted-imports)",
    remedy: "web/src/app/*/route.ts",
    source: lines(
      'import { Route } from "effect/ui";',
      'import { Router } from "effect/ui";',
    ),
    violatingLines: [1],
    flaggedPaths: [
      ...NEW_TREE_PATHS,
      "web/src/app/public/main.ts",
      "web/src/privacy/pages/Privacy.ts",
    ],
    exemptPaths: ["web/src/app/public/route.ts"],
  },
  {
    name: "effect/ui/kit の Button・Input・Select を import する",
    code: "eslint(no-restricted-imports)",
    remedy: "web/src/shared/ui/",
    source: lines(
      'import { Button } from "effect/ui/kit";',
      'import { Input } from "effect/ui/kit";',
      'import { Select } from "effect/ui/kit";',
      'import { Dialog } from "effect/ui/kit";',
    ),
    violatingLines: [1, 2, 3],
    flaggedPaths: [...NEW_TREE_PATHS, "web/src/privacy/pages/Privacy.ts"],
    exemptPaths: ["web/src/shared/ui/button-view.ts"],
  },
  {
    name: "Effect を自分で走らせる",
    code: "taimei(no-effect-run-in-web)",
    remedy: "runtime が走らせる",
    source: lines(
      "export const forked = () => Effect.runFork(Effect.void);",
      "export const awaited = () => Effect.runPromise(Effect.void);",
      "export const described = Effect.void;",
    ),
    violatingLines: [1, 2],
    flaggedPaths: [
      "web/src/probe.ts",
      "web/src/main.ts",
      "web/src/app/public/main.ts",
      "web/src/app/public/entry.ts",
      "web/foldkit/app/public/entry.ts",
    ],
    exemptPaths: [
      "web/src/app/started-in-root.ts",
      "web/prerender.ts",
      "web/foldkit/prerender.ts",
      "web/src/__tests__/probe.ts",
    ],
  },
  {
    name: "effect/ui の component の update に、handler の record でない物を渡す",
    code: "taimei(effect-ui-update-is-handler-record)",
    remedy: "tag ごとに handler を並べた object literal",
    source: lines(
      "export const byFunction = Def.make({ init, update: ($) => $.model, view });",
      "export const byVariable = Def.make({ init, update: handlers, view });",
      "export const byShorthand = Def.make({ init, update, view });",
      "export const byDefUpdate = Def.make({ init, update: Def.update({}), view });",
      'export const byLogic = Html.component("A")({}).logic({ init, "update": ($) => $.model } as const);',
      "export const byRecord = Def.make({ init, update: { Reset: ($) => $.model }, view });",
      "export const byAssertedRecord = Def.make({ init, update: { Reset: ($) => $.model } satisfies Handlers, view });",
      "export const command = SaveTodo.make({ update });",
    ),
    violatingLines: [1, 2, 3, 4, 5],
    flaggedPaths: [...NEW_TREE_PATHS, "web/src/app/public/main.ts"],
    exemptPaths: OLD_TREE_PATHS,
  },
  {
    name: "effect/ui の Command.Service に error を書く",
    code: "taimei(no-error-in-command-service)",
    remedy: "body の中で失敗を message に変えて success の message で返す",
    source: lines(
      'export class Failing extends Command.Service<Failing>()("a", { success: Message, error: Failed }) {}',
      'export class ByNamespace extends Ui.Command.Service<ByNamespace>()("b", { error: Failed } as const) {}',
      'export class Save extends Command.Service<Save>()("c", { args: { error: Schema.String }, success: Message }) {}',
      'export const read = Command.make("d", { error: 1 }, () => Effect.void);',
    ),
    violatingLines: [1, 2],
    flaggedPaths: [...NEW_TREE_PATHS, "web/src/dashboard/mutation.ts"],
    exemptPaths: OLD_TREE_PATHS,
  },
  {
    name: "値を script か HTML として解釈させる属性と property を書く",
    code: "taimei(no-string-run-as-script-or-html)",
    remedy: ".on で受け、文字は .children で描く",
    source: lines(
      'export const byAttr = h.a.attr("onclick", input);',
      "export const byAttrs = h.a.attrs({ href, onmouseover: input });",
      'export const byQuotedKey = h.a.attrs({ "onerror": input } as const);',
      'export const inUpperCase = h.a.attr("onClick", input);',
      'export const byProp = h.a.prop("innerHTML", input);',
      "export const byProps = h.a.props({ onclick: save });",
      'export const bySrcdoc = h.iframe.attr("srcdoc", input);',
      'export const byChoice = h.a.attr(open ? "onclick" : "title", input);',
      "export const byObjectChoice = h.a.attrs(open ? { onclick: input } : {});",
      'export const byComputedKey = h.a.attrs({ ["onclick"]: input });',
      "export const bySpread = h.a.attrs({ href, ...(open && { onclick: input }) });",
      'export const byOn = h.a.on("click", Message.Clicked());',
      'export const other = h.a.attr("href", input).attrs({ id: "on", rel: "external" });',
      "export const byVariable = h.a.attrs({ [onlineKey]: input });",
    ),
    violatingLines: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    flaggedPaths: [...NEW_TREE_PATHS, "web/src/shared/ui/button-view.ts"],
    exemptPaths: OLD_TREE_PATHS,
  },
  {
    name: "effect/ui の update の handler が、step でない Model を返す",
    code: "taimei(effect-ui-handler-returns-step)",
    remedy: "$ の step を返し",
    source: lines(
      "export const violating = Def.make({ init, view, update: {",
      "  Reset: () => ({ count: 0 }),",
      "  Increment: ($) => UiStruct.evolve($.model, { count: 1 }),",
      "  Toggled: ($) => ($.model.open ? { open: false } : $.model),",
      "  Restored: () => cached ?? ({ count: 1 } as Model),",
      "  Sequenced: () => (ready, { count: 1 }),",
      "  Cleared() { return { count: 0 }; },",
      "  Nested: ($) => { if ($.model.open) { return { open: false }; } return $.model; },",
      "} });",
      "export const following = Def.make({ init, view, update: {",
      "  Reset: ($) => $.set({ count: 0 }),",
      "  Increment: ($) => $.evolve({ count: (count) => count + 1 }),",
      "  Kept: ($) => $.model,",
      "  Saved: ($) => { const next = () => { return { count: 1 }; }; return $.evolve(next()).run(Save.make({})); },",
      "} });",
      "export const command = Save.make({ update: { Reset: () => ({ count: 0 }) } });",
    ),
    violatingLines: [2, 3, 4, 5, 6, 7, 8],
    flaggedPaths: [...NEW_TREE_PATHS, "web/src/privacy/pages/Privacy.ts"],
    exemptPaths: OLD_TREE_PATHS,
  },
  {
    name: "document を離れる書き方をする",
    code: "taimei(leave-spa-only-in-leave-spa)",
    remedy: "web/src/shared/leave-spa.ts だけが書く",
    source: lines(
      'export const replace = Effect.sync(() => window.location.replace("/auth"));',
      'export const assign = Effect.sync(() => { window.location.href = "/auth"; });',
      "export const read = Effect.sync(() => window.location.href);",
    ),
    violatingLines: [1, 2],
    flaggedPaths: ["web/src/probe.ts", "web/src/app/public/main.ts"],
    exemptPaths: ["web/src/shared/leave-spa.ts", "web/src/__tests__/probe.ts"],
  },
  {
    name: "Command を import しない file が SpaHttpClient を import する",
    code: "taimei(spa-http-client-only-in-command-files)",
    remedy: "Command を import して Command を作る file",
    source: lines(
      'import { SpaHttpClient } from "../shared/spa-http-client";',
      'import { type SpaHttpClient as Shape } from "../shared/spa-http-client";',
      'import type { Command } from "effect/ui";',
      'import { type Command as CommandType, UiSchema } from "effect/ui";',
      'import { Command as OtherCommand } from "foldkit";',
    ),
    violatingLines: [1],
    flaggedPaths: ["web/src/probe.ts", "web/src/dashboard/pages/Probe.ts"],
    exemptPaths: [
      "web/src/app/dashboard/entry.ts",
      "web/src/__tests__/probe.ts",
      "web/foldkit/probe.ts",
    ],
  },
  {
    name: "web の外の test でない file にコメントを書く (印の ponytail: ・shortcut: ・@effect-leakable-service は通る)",
    code: "taimei(no-code-comment-outside-web)",
    remedy: "directive",
    source: COMMENT_SOURCE,
    violatingLines: [3, 5],
    flaggedPaths: [
      "src/lib/probe.ts",
      "db/probe.ts",
      "infra/probe.ts",
      "testing/probe.ts",
      "scripts/probe.ts",
      "lint/probe.mts",
    ],
    exemptPaths: [
      "src/__tests__/probe.ts",
      "db/__tests__/probe.ts",
      "e2e/tests/probe.ts",
      "nested/src/probe.ts",
    ],
  },
  {
    name: "web にコメントを書く (block の oxlint-disable-next-line と、印の ponytail: ・@effect-leakable-service も通らない)",
    code: "taimei(no-code-comment)",
    remedy: "directive",
    source: COMMENT_SOURCE,
    violatingLines: [3, 5, 7, 8, 9],
    flaggedPaths: WEB_PATHS,
    exemptPaths: [],
  },
];

const diagnosticsByRule = new Map<
  ScopedRule,
  ReturnType<typeof oxlintDiagnosticsByFile>
>();

const diagnosticsOf = (rule: ScopedRule, file: string) => {
  const computed =
    diagnosticsByRule.get(rule) ??
    oxlintDiagnosticsByFile(
      Object.fromEntries(
        [...rule.flaggedPaths, ...rule.exemptPaths].map((fixture) => [
          fixture,
          rule.source,
        ]),
      ),
      rule.code,
    );
  diagnosticsByRule.set(rule, computed);
  return computed[file] ?? [];
};

const expectations = SCOPED_RULES.flatMap((rule) => [
  ...rule.flaggedPaths.map((file) => ({
    rule,
    file,
    verdict: "違反の行が指摘される",
    lines: rule.violatingLines,
  })),
  ...rule.exemptPaths.map((file) => ({
    rule,
    file,
    verdict: "指摘されない",
    lines: [],
  })),
]);

it.each(expectations)(
  "$rule.name と、$file では $verdict",
  ({ rule, file, lines: expected }) => {
    expect(sortedLines(diagnosticsOf(rule, file))).toEqual(expected);
  },
);

it.each(
  SCOPED_RULES.filter(({ code }) => code.startsWith("taimei(")).flatMap(
    (rule) => rule.flaggedPaths.map((file) => ({ rule, file })),
  ),
)(
  "$rule.name と、$file では違反の行ごとに 1 回だけ指摘される",
  ({ rule, file }) => {
    expect(
      diagnosticsOf(rule, file)
        .map(({ line }) => line)
        .sort((left, right) => left - right),
    ).toEqual(rule.violatingLines);
  },
);

it.each(
  SCOPED_RULES.flatMap((rule) =>
    rule.flaggedPaths.map((file) => ({ rule, file })),
  ),
)(
  "$rule.name と、$file の指摘の文言は直し方 ($rule.remedy) を言う",
  ({ rule, file }) => {
    expect(
      diagnosticsOf(rule, file)
        .map(({ message }) => message)
        .filter((message) => !message.includes(rule.remedy)),
    ).toEqual([]);
  },
);

const probePathOf = (file: string) =>
  file.replace(/\*\*$/, "probe.ts").replace(/\*+/g, "probe");

const probeSpecifierOf = ({ group: [first = ""] }: RestrictedImport) =>
  first
    .replace(/^\*\*\//, "../")
    .replace(/\/\*\*$/, "/probe")
    .replace("**/[A-Z]*", "Probe");

const importsOf = (table: readonly RestrictedImport[]) =>
  lines(
    ...table.map((restriction) => {
      const names = restriction.importNames?.join(", ");
      const clause = names === undefined ? "" : `{ ${names} } from `;
      return `import ${clause}"${probeSpecifierOf(restriction)}";`;
    }),
  );

const allowedFileExpectations = [
  OUTSIDE_WEB_RESTRICTED_IMPORTS,
  WEB_SRC_RESTRICTED_IMPORTS,
].flatMap((table) =>
  allowedFilesOf(table).map((file) => ({
    file,
    probe: probePathOf(file),
    source: importsOf(table),
    flaggedLines: table.flatMap((restriction, index) =>
      isAllowedIn(restriction, file) ? [] : [index + 1],
    ),
  })),
);

const lintedAllowedFiles = oxlintLinesByFile(
  Object.fromEntries(
    allowedFileExpectations.map(({ probe, source }) => [probe, source]),
  ),
  "eslint(no-restricted-imports)",
);

it.each(allowedFileExpectations)(
  "$file では、使ってよい制限の import だけが外れ、ほかの制限は効き続ける",
  ({ probe, flaggedLines }) => {
    expect(flaggedLines).not.toEqual([]);
    expect(lintedAllowedFiles[probe]).toEqual(flaggedLines);
  },
);
