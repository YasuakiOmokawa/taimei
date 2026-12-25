import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { prerenderedDocument } from "../../prerender";

const TEMPLATE = readFileSync(
  path.join(import.meta.dirname, "../../index.html"),
  "utf8",
);

const bodyIn = (document: string) =>
  /<div id="root" data-prerendered-path="[^"]*">(.*)<\/div>\n/s.exec(
    document,
  )?.[1] ?? "";

describe("公開ページの prerender", () => {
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
      expect(bodyIn(document)).toContain("</h1>");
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
