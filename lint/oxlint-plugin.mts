import path from "node:path";

type AstNode = {
  readonly type: string;
  readonly name?: string;
  readonly value?: unknown;
  readonly computed?: boolean;
  readonly object?: AstNode;
  readonly property?: AstNode;
  readonly callee?: AstNode;
  readonly arguments?: readonly AstNode[];
  readonly key?: AstNode;
  readonly source?: AstNode | null;
  readonly parent?: AstNode;
  readonly init?: AstNode | null;
  readonly right?: AstNode;
  readonly left?: AstNode;
  readonly expression?: AstNode;
  readonly expressions?: readonly AstNode[];
  readonly quasis?: readonly { readonly value: { readonly cooked?: string } }[];
  readonly properties?: readonly AstNode[];
  readonly argument?: AstNode | null;
  readonly consequent?: AstNode;
  readonly alternate?: AstNode | null;
  readonly typeAnnotation?: AstNode;
  readonly moduleReference?: AstNode;
};

type Comment = {
  readonly type: "Line" | "Block" | "Shebang";
  readonly value: string;
  readonly range: readonly [number, number];
};

type Scope = {
  readonly upper: Scope | null;
  readonly through: readonly { readonly identifier: AstNode }[];
};

type RuleContext = {
  readonly cwd: string;
  readonly filename: string;
  readonly report: (descriptor: {
    readonly node: AstNode | Comment;
    readonly message: string;
  }) => void;
  readonly sourceCode: {
    readonly text: string;
    readonly getText: (node: AstNode) => string;
    readonly getScope: (node: AstNode) => Scope;
    readonly getAllComments: () => readonly Comment[];
  };
};

type Visitors = Readonly<Record<string, (node: AstNode) => void>>;

type Visit = (
  report: (node: AstNode | Comment) => void,
  context: RuleContext,
  file: string,
) => Visitors;

export type Example = string | { readonly at: string; readonly code: string };

export type Rule = {
  readonly guards: string;
  readonly in: readonly string[];
  readonly except?: readonly string[];
  readonly message: string;
  readonly bad: readonly [Example, ...Example[]];
  readonly ok?: readonly Example[];
  readonly imports?: RegExp;
  readonly visit?: Visit;
};

const stringOf = (node: AstNode | null | undefined) => {
  const value =
    node?.type === "TemplateLiteral" && node.expressions?.length === 0
      ? node.quasis?.[0]?.value.cooked
      : node?.value;
  return typeof value === "string" ? value : undefined;
};

const memberPathOf = (node: AstNode | undefined): string => {
  if (node?.type === "Identifier") {
    return node.name ?? "";
  }
  if (node?.type === "MemberExpression" && node.computed !== true) {
    return `${memberPathOf(node.object)}.${node.property?.name ?? ""}`;
  }
  return "";
};

const nameOfKey = (computed: boolean | undefined, key: AstNode | undefined) =>
  computed === true ? stringOf(key) : (key?.name ?? stringOf(key));

const repoPathOf = (specifier: string, importer: string) =>
  specifier.startsWith(".")
    ? path.join(path.dirname(importer), specifier)
    : specifier.replace(/^@\//, "");

const importVisitors = (
  banned: RegExp,
  report: (node: AstNode) => void,
  file: string,
): Visitors => {
  const check = (node: AstNode, source = node.source) => {
    if (banned.test(repoPathOf(stringOf(source) ?? "", file))) {
      report(node);
    }
  };
  return {
    ImportDeclaration: (node) => check(node),
    ExportNamedDeclaration: (node) => check(node),
    ExportAllDeclaration: (node) => check(node),
    ImportExpression: (node) => check(node),
    TSImportEqualsDeclaration: (node) =>
      check(node, node.moduleReference?.expression),
  };
};

const STORAGE_NAMES = [
  "localStorage",
  "sessionStorage",
  "indexedDB",
  "cookieStore",
];

const STORAGE_GLOBALS = [...STORAGE_NAMES, "caches"];

const isStorageMember = (object: string | undefined, property: string) =>
  STORAGE_NAMES.includes(property) ||
  (property === "caches" &&
    ["window", "globalThis", "self"].includes(object ?? "")) ||
  (property === "cookie" && object === "document");

const readsBrowserStorage: Visit = (report, context) => ({
  Program: (program) => {
    const scope = context.sourceCode.getScope(program);
    for (const { identifier } of (scope.upper ?? scope).through) {
      if (STORAGE_GLOBALS.includes(identifier.name ?? "")) {
        report(identifier);
      }
    }
  },
  MemberExpression: (node) => {
    const property = nameOfKey(node.computed, node.property);
    if (
      property !== undefined &&
      isStorageMember(node.object?.name, property)
    ) {
      report(node);
    }
  },
  ObjectPattern: (node) => {
    const source = node.parent?.init ?? node.parent?.right;
    for (const taken of node.properties ?? []) {
      const property = nameOfKey(taken.computed, taken.key);
      if (property !== undefined && isStorageMember(source?.name, property)) {
        report(taken);
      }
    }
  },
});

const ASSERTIONS = [
  "TSAsExpression",
  "TSNonNullExpression",
  "TSSatisfiesExpression",
  "TSTypeAssertion",
];

const possibleValuesOf = (
  node: AstNode | null | undefined,
): readonly AstNode[] => {
  if (!node) {
    return [];
  }
  if (ASSERTIONS.includes(node.type)) {
    return possibleValuesOf(node.expression);
  }
  if (node.type === "ConditionalExpression") {
    return [node.consequent, node.alternate].flatMap(possibleValuesOf);
  }
  if (node.type === "LogicalExpression") {
    return [node.left, node.right].flatMap(possibleValuesOf);
  }
  return node.type === "SequenceExpression"
    ? possibleValuesOf(node.expressions?.at(-1))
    : [node];
};

const keyNamesIn = (value: AstNode | null | undefined): readonly unknown[] =>
  possibleValuesOf(value).flatMap(({ properties }) =>
    (properties ?? []).flatMap(({ type, computed, key, argument }) =>
      type === "SpreadElement"
        ? keyNamesIn(argument)
        : [computed === true ? key?.value : (key?.name ?? key?.value)],
    ),
  );

const writtenNamesOf = ({ callee, arguments: given }: AstNode) => {
  const setter = memberPathOf(callee);
  if (/\.(attr|prop)$/.test(setter)) {
    return possibleValuesOf(given?.[0]).map(({ value }) => value);
  }
  return /\.(attrs|props)$/.test(setter) ? keyNamesIn(given?.[0]) : [];
};

const RUN_AS_SCRIPT_OR_HTML = /^(on[a-z]+|innerHTML|outerHTML|srcdoc)$/i;

const LINE_DIRECTIVES = [
  /^\/\s*<reference/,
  /^\s*@ts-expect-error/,
  /^\s*oxlint-disable-next-line\s/,
];

const BLOCK_DIRECTIVES = [/^\s*@vite-ignore/];

const SHORTCUT_MARKER = /^\s*ponytail:/;

const commentsOtherThanDirectives: Visit = (report, context, file) => {
  const line = file.startsWith("web/")
    ? LINE_DIRECTIVES
    : [...LINE_DIRECTIVES, SHORTCUT_MARKER];
  return {
    Program: () => {
      for (const comment of context.sourceCode.getAllComments()) {
        const allowed = comment.type === "Line" ? line : BLOCK_DIRECTIVES;
        if (
          comment.type !== "Shebang" &&
          !allowed.some((directive) => directive.test(comment.value))
        ) {
          report(comment);
        }
      }
    },
  };
};

const RULE_NAME = String.raw`[\w@][\w@/-]*`;

const NEXT_LINE_DIRECTIVE_WITH_REASON = new RegExp(
  `^\\s*oxlint-disable-next-line (${RULE_NAME}(?:, ${RULE_NAME})*) -- \\S`,
);

const DIRECTIVE_RULE = "disable-directive-names-rule-and-reason";

const liftedOnlyByExcept = (listed: string) => {
  const name = listed.slice(listed.lastIndexOf("/") + 1);
  return name === DIRECTIVE_RULE || RULES[name]?.imports !== undefined;
};

const malformedDirectives: Visit = (report, context) => ({
  Program: () => {
    const { text } = context.sourceCode;
    for (const comment of context.sourceCode.getAllComments()) {
      if (!/^\s*(oxlint|eslint)-(disable|enable)/.test(comment.value)) {
        continue;
      }
      const start = comment.range[0];
      const before = text.slice(text.lastIndexOf("\n", start - 1) + 1, start);
      const listed = NEXT_LINE_DIRECTIVE_WITH_REASON.exec(comment.value)?.[1];
      if (
        comment.type !== "Line" ||
        before.trim() !== "" ||
        listed === undefined ||
        listed.split(", ").some(liftedOnlyByExcept)
      ) {
        report(comment);
      }
    }
  },
});

export const RULES: Readonly<Record<string, Rule>> = {
  "no-brand-cast": {
    guards: "事業所の分離。id の brand は検査を通った値だけが持つ",
    in: ["**"],
    message:
      "id の brand (CompanyId・TeamId・SkillId) の値は as で作らず、契約 (@taimei-code/auth-client/consumer-api) の CompanyId か db/ids.ts の Schema で作る (decode か make)",
    visit: (report, context) => ({
      TSAsExpression: (node) => {
        if (
          node.typeAnnotation !== undefined &&
          /\b(?:CompanyId|TeamId|SkillId)\b/.test(
            context.sourceCode.getText(node.typeAnnotation),
          )
        ) {
          report(node);
        }
      },
    }),
    bad: [
      "export const branded = value as CompanyId;",
      "export const chained = value as unknown as CompanyId;",
      "export const team = value as TeamId;",
      "export const skill = value as readonly SkillId[];",
      {
        at: "web/src/probe.ts",
        code: "export const branded = value as CompanyId;",
      },
    ],
    ok: [
      "export const plain = value as string;",
      'export const quoted = "as CompanyId" as string;',
    ],
  },
  "no-local-company-id-brand": {
    guards: "事業所の分離。同じ名前の brand は型の上で区別されない",
    in: ["**"],
    except: ["web/**"],
    message:
      "事業所 id の brand は taimei で作らず、契約 (@taimei-code/auth-client/consumer-api) の CompanyId を使う。同じ名前の brand は型の上で区別されない",
    visit: (report) => ({
      CallExpression: (node) => {
        const callee = memberPathOf(node.callee);
        if (
          (callee === "brand" || callee.endsWith(".brand")) &&
          node.arguments?.length === 1 &&
          node.arguments[0]?.value === "CompanyId"
        ) {
          report(node);
        }
      },
    }),
    bad: [
      'export const CompanyId = Schema.String.pipe(Schema.brand("CompanyId"));',
    ],
    ok: ['export const TeamId = Schema.String.pipe(Schema.brand("TeamId"));'],
  },
  "company-id-from-session-or-db": {
    guards: "事業所の分離。事業所 id は session か DB からしか作れない",
    in: ["**/src/**", "**/db/**"],
    except: [
      "web/**",
      "**/__tests__/**",
      "**/src/auth.ts",
      "**/src/lib/purge-departed.ts",
    ],
    message:
      "CompanyId の make 系と、CompanyId だけを引数に取る呼び出し (decode、is、Array など) を書けるのは、session を確かめる src/auth.ts と、DB の行を読む src/lib/purge-departed.ts だけ。ほかの場所は session か DB から受け取った CompanyId を使う",
    visit: (report) => {
      const onlyCompanyId = (node: AstNode) => {
        if (
          node.arguments?.length === 1 &&
          node.arguments[0]?.type === "Identifier" &&
          node.arguments[0].name === "CompanyId"
        ) {
          report(node);
        }
      };
      return {
        MemberExpression: (node) => {
          if (
            node.computed !== true &&
            node.object?.type === "Identifier" &&
            node.object.name === "CompanyId" &&
            node.property?.name?.startsWith("make")
          ) {
            report(node);
          }
        },
        CallExpression: onlyCompanyId,
        NewExpression: onlyCompanyId,
      };
    },
    bad: [
      'export const made = CompanyId.make("x");',
      'export const decoded = Schema.decodeUnknownSync(CompanyId)("x");',
      "export const constructed = new Holder(CompanyId);",
      { at: "db/auth.ts", code: 'export const made = CompanyId.make("x");' },
    ],
    ok: ["export const withOther = pair(CompanyId, 1);"],
  },
  "request-db-only-in-entries": {
    guards:
      "事業所の分離。接続を作れると、任意の事業所 id で読み取りの関数を呼べる",
    in: ["**"],
    except: [
      "web/**",
      "db/__tests__/request-db.test.ts",
      "src/worker.ts",
      "testing/check-staging-database.ts",
      "testing/staging-worker.ts",
    ],
    message:
      "接続を作る db/request-db は、Worker の入口 (src/worker.ts) と本番以外の入口 (testing/) だけが使う。query は Service の中で Db・ReadDb から書く",
    imports: /^db\/request-db(\.[jt]s)?$/,
    bad: [
      'import { withRequestDb } from "@/db/request-db";',
      'import type { withRequestDb } from "./db/request-db";',
      'export { withRequestDb } from "./db/request-db.js";',
      {
        at: "db/__tests__/probe.ts",
        code: 'export const lazy = () => import("../request-db");',
      },
      {
        at: "db/probe.ts",
        code: 'export { withRequestDb } from "./request-db";',
      },
    ],
    ok: ['import { nearby } from "./request-db";'],
  },
  "effect-http-only-in-contract-adapters": {
    guards:
      "入力の検証と事業所の分離。契約の decode を通らない口になり、画面では session の印の無い要求が、別のタブで切り替えた後の事業所に書き込む",
    in: ["**"],
    except: [
      "src/__tests__/fake-auth-host.ts",
      "src/auth.ts",
      "src/spa-http-api.ts",
      "web/src/shared/spa-http-client.ts",
    ],
    message:
      "effect/http を使えるのは、契約の web handler を組む src/spa-http-api.ts、auth ホストへの契約の client を作る src/auth.ts、画面の契約の client を作る web/src/shared/spa-http-client.ts だけ (ADR-0007)。handler は契約が decode した値を受けて成功の値を返し、画面は SpaHttpClient で呼ぶ",
    imports: /^effect\/http(\/|$)/,
    bad: [
      'import { HttpClient } from "effect/http";',
      'import { get } from "effect/http/HttpClient";',
      'export const lazy = () => import("effect/http");',
      "export const quoted = () => import(`effect/http`);",
      {
        at: "web/src/dashboard/probe.ts",
        code: 'import { HttpClient } from "effect/http";',
      },
    ],
    ok: ['import { HttpApi } from "effect/http-api";'],
  },
  "no-non-production-auth-client": {
    guards: "本番の Worker に、試験用の口 (誰の session でも作れる) を入れない",
    in: ["**"],
    except: [
      "web/**",
      "e2e/tests/utils/testing-auth.ts",
      "testing/__tests__/worker.test.ts",
      "testing/worker.ts",
    ],
    message:
      "本番以外の道具は本番の Worker (src/) に入れない。使えるのは本番以外の入口 (testing/) と e2e の試験 API の helper だけ",
    imports: /^@taimei-code\/auth-client-non-production$/,
    bad: [
      'import { testingAuth } from "@taimei-code/auth-client-non-production";',
      'export const lazy = () => import("@taimei-code/auth-client-non-production");',
    ],
    ok: ['import { CompanyId } from "@taimei-code/auth-client/consumer-api";'],
  },
  "no-auth-client-in-web": {
    guards: "server の module と秘密を画面に入れない",
    in: ["web/**"],
    message:
      "SPA (web/) は taimei-auth の SDK を import しない。CompanyId を作るのは Worker の src/auth.ts と src/lib/purge-departed.ts だけで、SPA は API の応答から受け取る",
    imports: /^@taimei-code\/auth-client(-non-production$|\/|$)/,
    bad: [
      'import { ConsumerApi } from "@taimei-code/auth-client/consumer-api/x";',
      'import { createClient } from "@taimei-code/auth-client";',
      'import { testingAuth } from "@taimei-code/auth-client-non-production";',
    ],
    ok: ['import { Schema } from "effect";'],
  },
  "fields-only-in-forms": {
    guards:
      "起きた不具合の再発。page が下書きを持っていた時に、保存した後に届いた値を隠し (#708)、応答を待つ間に打った値を消した (#856)",
    in: ["web/src/dashboard/pages/**"],
    message:
      "page は入力の欄を直に描かない。下書きを戻すことと片付けることは、下書きを持つ form (web/src/dashboard/*-form.ts) が行う。足りなければ form を足す (ADR-0014)",
    imports:
      /^web\/src\/(shared\/ui\/(input|select)-view|dashboard\/submit-form-view)(\.[jt]s)?$/,
    visit: (report) => ({
      MemberExpression: (node) => {
        if (/(^|\.)h\.(input|select|textarea)$/.test(memberPathOf(node))) {
          report(node);
        }
      },
    }),
    bad: [
      'import { inputView } from "../../shared/ui/input-view";',
      'import { selectView } from "../../shared/ui/select-view.js";',
      'import { submitFormView } from "../submit-form-view";',
      'export const field = h.input.class("border").value($.model.draft);',
      "export const field = shown.h.select.children(options);",
    ],
    ok: [
      'import { nameFormView } from "../name-form";',
      'export const list = h.ul.class("divide-y");',
    ],
  },
  "no-persistence-in-web": {
    guards: "事業所のデータを端末に残さない",
    in: ["web/**"],
    message:
      "画面の cache は Model (メモリ) だけに持つ。effect/persistence は使わない",
    imports: /^effect\/persistence(\/|$)/,
    bad: [
      'import { Persisted } from "effect/persistence";',
      'import { Persisted } from "effect/persistence/x/y";',
    ],
    ok: ['import { Schema } from "effect";'],
  },
  "no-browser-storage-in-web": {
    guards: "事業所のデータを端末に残さない",
    in: ["web/**"],
    except: ["web/src/**/__tests__/**"],
    message:
      "web は browser の storage を使わない。画面の cache は Model (メモリ) だけに持つ",
    visit: readsBrowserStorage,
    bad: [
      'export const read = () => localStorage.getItem("a");',
      "export const read = () => sessionStorage;",
      'export const open = () => indexedDB.open("a");',
      'export const open = () => caches.open("a");',
      'export const read = () => cookieStore.get("a");',
      "export const read = () => document.cookie;",
      "export const read = (host: Window) => host.localStorage;",
      'export const read = (host: Window) => host["sessionStorage"];',
      "export const read = () => self.caches;",
      "export const { cookie } = document;",
    ],
    ok: [
      "export const read = (model: Model) => model.caches + model.cookie;",
      "export const read = (localStorage: Store) => localStorage.value;",
    ],
  },
  "no-string-run-as-script-or-html": {
    guards: "script の注入",
    in: ["web/src/**", "web/prerender.ts"],
    message:
      "on*・innerHTML・outerHTML・srcdoc を書かない。値が script か HTML として解釈され、利用者の入力が入ると script の注入になる。event は .on で受け、文字は .children で描く",
    visit: (report) => ({
      CallExpression: (node) => {
        if (
          writtenNamesOf(node).some((name) =>
            RUN_AS_SCRIPT_OR_HTML.test(String(name)),
          )
        ) {
          report(node.callee?.property ?? node);
        }
      },
    }),
    bad: [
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
    ],
    ok: [
      'export const byOn = h.a.on("click", Message.Clicked());',
      'export const other = h.a.attr("href", input).attrs({ id: "on", rel: "external" });',
      "export const byVariable = h.a.attrs({ [onlineKey]: input });",
    ],
  },
  [DIRECTIVE_RULE]: {
    guards:
      "ほかの規則を黙らせる口。/* oxlint-disable */ は規則自身も黙らせるので、file 全体の抑止は lint/__tests__/rules.test.ts が止める",
    in: ["**"],
    message:
      "lint の例外は、外す行の上の行に // oxlint-disable-next-line <rule> -- <理由> だけを書く (file や範囲や行末で外さず、rule と理由を省かない)。import の制限は directive で外さず lint/oxlint-plugin.mts の規則の except に file を足し、この検査の rule は外さない",
    visit: malformedDirectives,
    bad: [
      "// oxlint-disable-next-line no-var\nvar a = 1;",
      "/* oxlint-disable-next-line no-var -- 理由 */\nvar a = 1;",
      "// oxlint-disable no-var\nvar a = 1;",
      "var a = 1;\n// oxlint-enable no-var",
      "var a = 1; // oxlint-disable-next-line no-var -- 理由",
      "// eslint-disable-next-line no-var -- 理由\nvar a = 1;",
      "// oxlint-disable-next-line no-var, -- -- 理由\nvar a = 1;",
      "// oxlint-disable-next-line no-var, taimei/no-persistence-in-web -- 理由\nvar a = 1;",
      "// oxlint-disable-next-line request-db-only-in-entries -- 理由\nvar a = 1;",
      "// oxlint-disable-next-line taimei/disable-directive-names-rule-and-reason -- 理由\nvar a = 1;",
    ],
    ok: [
      "// oxlint-disable-next-line no-var -- 理由\nvar a = 1;",
      "// oxlint-disable-next-line no-var, taimei/no-brand-cast -- 理由\nvar a = 1;",
      'export const quoted = "// oxlint-disable no-var";',
    ],
  },
  "no-code-comment": {
    guards:
      "maintainer の決まり。規則を足す前に 27 行の違反が残っていた (#741)",
    in: ["**"],
    message:
      "コードにコメントを書かない (// MODEL などの見出しと // NOTE も)。理由は名前・型・共有定数・test 名へ移す。書けるのは directive (@ts-expect-error・oxlint-disable-next-line <rule>・/// <reference・@vite-ignore) と、web の外の // ponytail: だけ",
    visit: commentsOtherThanDirectives,
    bad: [
      "// 説明\nexport const a = 1;",
      "/* 区切り */\nexport const a = 1;",
      "export const a = 1; // 行末の説明",
      "// biome-ignore lint/suspicious/noExplicitAny: 理由\nexport const a = 1;",
      {
        at: "web/src/probe.ts",
        code: "// ponytail: 近道\nexport const a = 1;",
      },
    ],
    ok: [
      "#!/usr/bin/env bun\nexport const a = 1;",
      '/// <reference types="vite/client" />\nexport const a = 1;',
      "// @ts-expect-error\nexport const a: string = 1;",
      "// oxlint-disable-next-line no-var -- 理由\nvar a = 1;",
      "export const load = () => import(/* @vite-ignore */ path);",
      {
        at: "src/probe.ts",
        code: "export const a = 1; // ponytail: 近道",
      },
    ],
  },
};

const matchesAny = (file: string, globs: readonly string[]) =>
  globs.some((glob) => path.matchesGlob(file, glob));

export default {
  meta: { name: "taimei" },
  rules: Object.fromEntries(
    Object.entries(RULES).map(([name, rule]) => [
      name,
      {
        create: (context: RuleContext): Visitors => {
          const file = path.relative(context.cwd, context.filename);
          if (
            !matchesAny(file, rule.in) ||
            matchesAny(file, rule.except ?? [])
          ) {
            return {};
          }
          const report = (node: AstNode | Comment) =>
            context.report({ node, message: rule.message });
          return {
            ...(rule.imports && importVisitors(rule.imports, report, file)),
            ...rule.visit?.(report, context, file),
          };
        },
      },
    ]),
  ),
};
