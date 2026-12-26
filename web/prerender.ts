import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { Effect } from "effect";
import { Router } from "effect/ui";
import { HtmlServer } from "effect/ui/html";
import { PublicApp, publicAppProps } from "./src/app/public/main";
import { PublicRoute } from "./src/app/public/route";

const ROOT = '<div id="root"></div>';
const TITLE = /<title>[^<]*<\/title>/g;

const replacingOnly = (
  template: string,
  target: string | RegExp,
  replacement: string,
) => {
  const parts = template.split(target);
  if (parts.length !== 2) {
    throw new Error(
      `template に ${target} が ${parts.length - 1} 個ある (vite build の dist/index.html に 1 個のはず)`,
    );
  }
  return parts.join(replacement);
};

export const prerenderedDocument = async (template: string, url: string) => {
  const { html, head, failures } = await Effect.runPromise(
    HtmlServer.renderToHtml(PublicApp, publicAppProps).pipe(
      Effect.provide(Router.static({ routes: PublicRoute, url })),
    ),
  );
  if (failures.length > 0) {
    throw new Error(`${url} を描けない`, { cause: failures });
  }
  return replacingOnly(
    replacingOnly(template, TITLE, head),
    ROOT,
    `<div id="root" data-prerendered-path="${url}">${html}</div>`,
  );
};

const PRIVACY_FILE_SERVED_WITHOUT_TRAILING_SLASH_REDIRECT = "privacy.html";

const PAGES = [
  { url: "/", file: "index.html" },
  {
    url: "/privacy",
    file: PRIVACY_FILE_SERVED_WITHOUT_TRAILING_SLASH_REDIRECT,
  },
];

if (import.meta.main) {
  const [, , dist = path.join(import.meta.dirname, "dist")] = process.argv;
  const template = await readFile(path.join(dist, "index.html"), "utf8");
  for (const { url, file } of PAGES) {
    await writeFile(
      path.join(dist, file),
      await prerenderedDocument(template, url),
    );
  }
}
