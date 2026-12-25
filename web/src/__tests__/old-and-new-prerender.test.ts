import { readFileSync } from "node:fs";
import path from "node:path";
import { Effect, Option } from "effect";
import { renderToString } from "foldkit/experimental/server";
import { fromString } from "foldkit/url";
import { describe, expect, it } from "vitest";
import * as OldPublicApplication from "../../foldkit/app/public/main";
import { prerenderedDocument } from "../../prerender";

const TEMPLATE = readFileSync(
  path.join(import.meta.dirname, "../../index.html"),
  "utf8",
);

const oldRendered = async (url: string) => {
  const absoluteUrl = `http://localhost${url}`;
  const started = OldPublicApplication.init(
    Option.getOrThrow(fromString(absoluteUrl)),
  );
  const messages = await Promise.all(
    (started.commands ?? []).map(({ effect }) => Effect.runPromise(effect)),
  );
  const model = messages.reduce(
    (current, message) => OldPublicApplication.update(current, message).model,
    started.model,
  );
  return Effect.runPromise(
    renderToString(
      {
        routing: {},
        init: () => ({ model }),
        view: OldPublicApplication.view,
      },
      { url: absoluteUrl, isHydratable: false },
    ),
  );
};

const sortedClassNames = (value: string) => value.split(" ").sort().join(" ");

const inOneAttributeOrder = (html: string) =>
  html.replace(
    /<([a-z][\w-]*)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*\/?>/gi,
    (_, tag, given) => {
      const attributes = [...given.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)]
        .map(
          ([, name, value = ""]) =>
            `${name}="${name === "class" ? sortedClassNames(value) : value}"`,
        )
        .sort();
      return `<${[tag, ...attributes].join(" ")}>`;
    },
  );

const withoutTabindexOfFocusableButton = (html: string) =>
  html.replace(/(<button[^>]*) tabindex="0"/g, "$1");

const withoutSpacesInStyle = (html: string) =>
  html.replace(/ style="[^"]*"/g, (style) => ` ${style.replaceAll(" ", "")}`);

const withoutLeavingMarks = (html: string) =>
  html.replaceAll(' rel="external"', "");

const withoutEffectUiMarks = (html: string) =>
  html.replace(/<!--[[\]].*?-->/g, "");

const bodyIn = (document: string) =>
  /<div id="root" data-prerendered-path="[^"]*">(.*)<\/div>\n/s.exec(
    document,
  )?.[1] ?? "";

describe("effect/ui で書いた公開ページの prerender", () => {
  it.each(["/", "/privacy"])(
    "%s の本文は、書き方 (属性・class の順と style の空白) をそろえ、effect/ui の印・document を離れる link の印・button の余分な tabindex を除くと、Foldkit の prerender と同じ",
    async (url) => {
      const rendered = bodyIn(await prerenderedDocument(TEMPLATE, url));

      expect(rendered).toContain("</h1>");
      expect(
        inOneAttributeOrder(
          withoutLeavingMarks(withoutEffectUiMarks(rendered)),
        ),
      ).toBe(
        inOneAttributeOrder(
          withoutSpacesInStyle(
            withoutTabindexOfFocusableButton((await oldRendered(url)).html),
          ),
        ),
      );
    },
  );

  it.each([
    ["/", "Taimei"],
    ["/privacy", "プライバシーポリシー"],
  ])(
    "%s の title は %s の 1 つだけで、title と本文のほかは template のまま",
    async (url, title) => {
      const document = await prerenderedDocument(TEMPLATE, url);

      expect(
        [...document.matchAll(/<title[^>]*>([^<]*)<\/title>/g)].map(
          ([, text]) => text,
        ),
      ).toEqual([title]);
      expect(
        document
          .replace(/<title[^>]*>[^<]*<\/title>/, "<title>Taimei</title>")
          .replace(
            ` data-prerendered-path="${url}">${bodyIn(document)}</div>`,
            "></div>",
          ),
      ).toBe(TEMPLATE);
    },
  );

  it.each([
    ["root の置き場", '<div id="root"></div>'],
    ["title", "<title>Taimei</title>"],
  ])(
    "template に%sが無いか 2 つあると、書き出さずに落ちる",
    async (_, marker) => {
      await expect(
        prerenderedDocument(TEMPLATE.replace(marker, ""), "/privacy"),
      ).rejects.toThrow("0 個ある");
      await expect(
        prerenderedDocument(
          TEMPLATE.replace(marker, marker + marker),
          "/privacy",
        ),
      ).rejects.toThrow("2 個ある");
    },
  );
});
