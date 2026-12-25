import { expect, it } from "vitest";
import oxlintConfig from "../../oxlint.config.mjs";
import { SpaApi } from "../../src/spa-contract";
import taimeiPlugin from "../oxlint-plugin.mjs";
import { oxlintLinesOf } from "./oxlint-fixture";

const TAIMEI_RULE = /^taimei\/(.+)$/;

const enabledTaimeiRules = () =>
  [
    ...new Set(
      [
        oxlintConfig.rules ?? {},
        ...(oxlintConfig.overrides ?? []).map(({ rules }) => rules ?? {}),
      ]
        .flatMap(Object.keys)
        .flatMap((rule) => TAIMEI_RULE.exec(rule)?.slice(1) ?? []),
    ),
  ].sort();

it("この repo の oxlint の plugin の rule は、すべて oxlint.config.mts で使い、使う rule はすべて plugin にある", () => {
  expect(Object.keys(taimeiPlugin.rules).sort()).toEqual(enabledTaimeiRules());
});

const FOLDKIT_PAGE = `import { Effect } from "effect";
import { Command } from "foldkit";

export const ReadTitle = Command.define("ReadTitle")({
  execute: () => Effect.succeed(document.title),
});

export const readLater = Effect.sync(() => window.scrollY);

export const titleAtDecisionTime = () => document.title;

export const later = (run: () => void) => setTimeout(run, 1);
`;

const EFFECT_UI_SCREEN = `import { Effect } from "effect";
import { Command } from "effect/ui";
import { Html } from "effect/ui/html";

export const ReadHref = Command.make("ReadHref", {}, () =>
  Effect.succeed(window.location.href),
);

export class SaveTitle extends Command.Service<SaveTitle>()("SaveTitle", {}) {
  static readonly layer = SaveTitle.toLayer(() =>
    Effect.sync(() => document.title),
  );
}

export const readInGenerator = Effect.gen(function* () {
  yield* Effect.void;
  return window.scrollY;
});

export const readByFn = Effect.fnUntraced(function* () {
  yield* Effect.void;
  return window.scrollY;
});

export const readByTry = Effect.tryPromise({
  try: () => fetch("/"),
  catch: (cause) => cause,
});

export const Page = Html.component("Page")({ message: {} }).make({
  init: () => ({ href: window.location.href }),
  update: {
    ClickedLogo: ($) => $.evolve({ href: () => window.location.href }),
  },
  view: ({ h }) => h.div.children(document.title),
});

export const evaluatedNow = Effect.succeed(window.location.href);
export const evaluatedByEager = Effect.mapEager(Effect.void, () => document.title);
export const heldInValue = Effect.succeed({ read: () => window.location.href });
export const otherMethod = Page.toLayerX(() => window.location.href);
`;

const taimeiLinesOf = (file: string, source: string) =>
  oxlintLinesOf(file, source, "taimei(");

it("Command の execute と Effect.sync の外の browser の global と、timer の行だけが指摘される", () => {
  expect(taimeiLinesOf("web/src/probe/Page.ts", FOLDKIT_PAGE)).toEqual([
    10, 12,
  ]);
});

it("effect/ui の component の init・update・view と、すぐ評価する値の中の browser の global だけが指摘され、Command の body と Effect の関数の中は指摘されない", () => {
  expect(taimeiLinesOf("web/src/probe/Page.ts", EFFECT_UI_SCREEN)).toEqual([
    31, 33, 35, 38, 39, 40, 41,
  ]);
});

const COMMENTED = `import type { Html } from "foldkit/html";

// なぜそうするかの説明
export type Page = Html;

/* 区切り */
// @ts-expect-error
export const page: Page = 1;

// biome-ignore lint/suspicious/noExplicitAny: oxlint は biome-ignore を読まない
export const loose: any = 1;
`;

it("web の file では、この file に効く directive でないコメントの行 (biome-ignore を含む) だけが指摘される", () => {
  expect(taimeiLinesOf("web/src/probe/commented.ts", COMMENTED)).toEqual([
    3, 6, 10,
  ]);
});

const LEAVING_DOCUMENT = `import { Effect } from "effect";
import { type leaveSpaToSignIn } from "../../shared/leave-spa";

export type Leave = typeof leaveSpaToSignIn;
export const replace = Effect.sync(() => window.location.replace("/auth"));
export const assignHref = Effect.sync(() => {
  window.location.href = "/auth";
});
export const assignLocation = Effect.sync(() => {
  window.location = "/auth";
});
export const appendToPathname = Effect.sync(() => {
  location.pathname += "/auth";
});
export const readHref = Effect.sync(() => window.location.href);
`;

it("web/src/shared/leave-spa.ts の外では、location.replace・location とその property への代入の行が指摘され、口の型だけの import と location.href の読み取りは指摘されない", () => {
  expect(taimeiLinesOf("web/src/probe/leaving.ts", LEAVING_DOCUMENT)).toEqual([
    5, 7, 10, 13,
  ]);
});

const FAILURE_LOOKUPS_IN_PAGE = `import { Cause, Exit } from "effect";

export const fromCause = (cause: Cause.Cause<unknown>) => Cause.findError(cause);
export const fromExit = (exit: Exit.Exit<unknown, unknown>) =>
  Exit.findErrorOption(exit);
export const isFailure = Exit.isFailure;
`;

it("web/src/shared/failure-message.ts の外では、Cause と Exit から失敗を取り出す行が指摘され、失敗かどうかを見るだけの行は指摘されない", () => {
  expect(
    taimeiLinesOf("web/src/probe/lookup.ts", FAILURE_LOOKUPS_IN_PAGE),
  ).toEqual([3, 5]);
});

const MUTATION_ENDPOINTS = `declare const client: {
  teams: { list: () => object };
  teamManagement: { create: (input: object) => object };
  myLevels: { saveMyLevels: (input: object) => object };
};
export const listed = client.teams.list();
export const created = client.teamManagement.create({});
export const saved = client.myLevels.saveMyLevels({});
export const { teams } = client;
export const { teamManagement } = client;
export const { myLevels: renamed } = client;
export const byLiteralKey = client["teamManagement"];
declare const SpaHttpClient: {
  use: (send: (taken: typeof client) => object) => object;
};
export const inCallback = SpaHttpClient.use(({ myLevels }) => myLevels);
declare const model: { myLevels: object; teamManagement: object };
export const ownField = model.myLevels;
export const { teamManagement: ownFieldTaken } = model;
`;

it("web/src/dashboard/mutation.ts の外では、契約の client から更新の endpoint の group (teamManagement・myLevels) を読む行・分割代入で取り出す行が指摘され、取得の group を読む行と、client でない値の同じ名前の field は指摘されない", () => {
  expect(
    taimeiLinesOf("web/src/dashboard/pages/Probe.ts", MUTATION_ENDPOINTS),
  ).toEqual([7, 8, 10, 11, 12, 16]);
  expect(
    taimeiLinesOf("web/src/dashboard/mutation.ts", MUTATION_ENDPOINTS),
  ).toEqual([]);
});

const contractGroups = Object.entries(SpaApi.groups).map(([name, group]) => ({
  name,
  isMutating: Object.values(group.endpoints).some(
    ({ method }) => method !== "GET",
  ),
}));

it("契約の group のうち、GET でない endpoint を持つものは、すべて更新の endpoint の rule が指摘する", () => {
  const eachGroupRead = contractGroups
    .map(({ name }, index) => `export const read${index} = client.${name};`)
    .join("\n");

  expect(
    taimeiLinesOf(
      "web/src/dashboard/pages/Probe.ts",
      `declare const client: Record<string, object>;\n${eachGroupRead}\n`,
    ),
  ).toEqual(
    contractGroups.flatMap(({ isMutating }, index) =>
      isMutating ? [index + 2] : [],
    ),
  );
});

const KEYED_ELEMENTS = `import type { Html, HtmlBuilder } from "foldkit/html";

export const rowViews = <Message>(
  h: HtmlBuilder<Message>,
): ReadonlyArray<Html> => [
  h.keyed("button")("a", []),
  h.keyed("input")("b", []),
  h.keyed("select")("c", []),
  h.keyed("textarea")("d", []),
  h.keyed("svg")("e", []),
  h.keyed("li")("f", []),
  h.el("button").children("g"),
  h.el("svg"),
  h.el("li"),
];
`;

it("h.keyed と h.el で書いた form の要素と svg は、h.<要素> と同じ場所でだけ指摘されず、ほかの要素は指摘されない", () => {
  expect(
    taimeiLinesOf("web/src/dashboard/pages/Probe.ts", KEYED_ELEMENTS),
  ).toEqual([6, 7, 8, 9, 10, 12, 13]);
  expect(
    taimeiLinesOf("web/src/shared/ui/probe-view.ts", KEYED_ELEMENTS),
  ).toEqual([10, 13]);
  expect(
    taimeiLinesOf("web/src/shared/ui/icon-view.ts", KEYED_ELEMENTS),
  ).toEqual([]);
});
