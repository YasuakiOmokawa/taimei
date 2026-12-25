import { expect, it } from "vitest";
import { TYPECHECK_TIMEOUT, typecheck } from "./typecheck-fixture";

const EXPERIMENTAL_API = "TS377135";

const EFFECT_UI_USES = `import { Command } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlScene } from "effect/ui/html/testing";
import { Button } from "effect/ui/kit";
import { Story } from "effect/ui/testing";

export const uses = [Command.make, Html.component, HtmlScene.make, Button, Story.make];
`;

const WEB_FILES = [
  "web/prerender.ts",
  "web/src/probe.ts",
  "web/src/app/public/entry.ts",
  "web/src/probe/__tests__/probe.test.ts",
];

const FILES_OUTSIDE_WEB = [
  "infra/probe.ts",
  "src/__tests__/probe.test.ts",
  "src/probe.ts",
];

const usesIn = (files: readonly string[]) =>
  Object.fromEntries(files.map((file) => [file, EFFECT_UI_USES]));

it(
  "effect/ui (experimental な API) は、web の file なら画面・起動・prerender・試験のどれで使っても型検査が通る",
  () => {
    expect(typecheck("web/tsconfig.json", usesIn(WEB_FILES))).toEqual({
      status: 0,
      stdout: "",
    });
  },
  TYPECHECK_TIMEOUT,
);

it(
  `effect/ui を src・infra の file で使うと、型検査が ${EXPERIMENTAL_API} で落ちる`,
  () => {
    const { status, stdout } = typecheck(
      "tsconfig.json",
      usesIn(FILES_OUTSIDE_WEB),
    );
    const flaggedFiles = stdout
      .split("\n")
      .filter((line) => line.includes(EXPERIMENTAL_API))
      .map((line) => line.slice(0, line.indexOf("(")));

    expect(status).not.toBe(0);
    expect([...new Set(flaggedFiles)].sort()).toEqual(FILES_OUTSIDE_WEB);
  },
  TYPECHECK_TIMEOUT,
);
