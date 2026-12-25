import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { servedFile } from "../public-parity";

let dist: string;
beforeEach(() => {
  dist = mkdtempSync(path.join(tmpdir(), "taimei-dist-"));
  for (const file of [
    "index.html",
    "privacy.html",
    "favicon.ico",
    "星 1.png",
  ]) {
    writeFileSync(path.join(dist, file), file);
  }
});
afterEach(() => rmSync(dist, { recursive: true, force: true }));

it.each<[pathname: string, file: string]>([
  ["/", "index.html"],
  ["/privacy", "privacy.html"],
  ["/favicon.ico", "favicon.ico", "星 1.png"],
  ["/%E6%98%9F%201.png", "星 1.png"],
  ["/no-such-page", "index.html"],
  ["/dashboard/teams", "index.html"],
])(
  "比べる build は、Static Assets と同じく %s に %s を返す",
  (pathname, file) => {
    expect(servedFile(dist, pathname)).toBe(path.join(dist, file));
  },
);
