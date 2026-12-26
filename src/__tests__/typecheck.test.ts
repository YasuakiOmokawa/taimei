import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, onTestFinished } from "vitest";
import core from "../../web/domain-projects/core.json";

const TIMEOUT = 120_000;
const TYPECHECK_CACHE_OF_THIS_REPO = ".cache";

type Sources = Readonly<Record<string, string>>;

const smallRepo = (copied: readonly string[], written: Sources) => {
  const dir = mkdtempSync(path.join(tmpdir(), "taimei-typecheck-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, "node_modules"));
  for (const entry of readdirSync("node_modules")) {
    if (entry !== TYPECHECK_CACHE_OF_THIS_REPO) {
      const module = path.join("node_modules", entry);
      symlinkSync(path.resolve(module), path.join(dir, module));
    }
  }
  for (const file of ["tsconfig.json", "web/tsconfig.json", ...copied]) {
    cpSync(file, path.join(dir, file));
  }
  for (const [file, source] of Object.entries(written)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), source);
  }
  return dir;
};

const rejectedBy = (cwd: string, ...[command = "", ...args]: string[]) => {
  const { status, stdout } = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    timeout: TIMEOUT,
  });
  const rejected: Record<string, string> = {};
  for (const [, file = "", code = "", message = ""] of stdout.matchAll(
    /^([^\s(][^(]*)\(\d+,\d+\): \w+ (TS\d+): (.*)$/gm,
  )) {
    rejected[file] = message.match(/effect\(\w+\)/)?.[0] ?? code;
  }
  return { failed: status !== 0, rejected };
};

const FLATTENING = (step: string) => `import { Effect } from "effect";
export const flat = Effect.succeed(Effect.succeed(1)).pipe(${step});
`;
const USING_EFFECT_UI = `import { Command } from "effect/ui";
export const make = Command.make;
`;

it(
  "型検査は、Effect の勧めから外れた書き方と、web の外の effect/ui (experimental な API) を落とし、勧めのとおりの書き方と web の effect/ui は通す",
  () => {
    const { stdout } = spawnSync("node_modules/.bin/effect-tsgo", [
      "get-exe-path",
    ]);
    const dir = smallRepo([], {
      "src/long-way.ts": FLATTENING("Effect.flatMap((inner) => inner)"),
      "src/flatten.ts": FLATTENING("Effect.flatten"),
      "src/ui.ts": USING_EFFECT_UI,
      "web/src/ui.ts": USING_EFFECT_UI,
      "probe.json": JSON.stringify({
        extends: "./web/tsconfig.json",
        compilerOptions: { incremental: false, types: [] },
        include: ["src", "web/src"],
      }),
    });

    expect(
      rejectedBy(dir, String(stdout).trim(), "--noEmit", "-p", "probe.json"),
    ).toEqual({
      failed: true,
      rejected: {
        "src/long-way.ts": "effect(flatMapIdentityToFlatten)",
        "src/ui.ts": "effect(experimentalApiUsage)",
      },
    });
  },
  TIMEOUT,
);

const EXPORTS = "export const value = 1;\n";

const importing = (...specifiers: readonly string[]) =>
  specifiers
    .map(
      (specifier, index) =>
        `import * as m${index} from "${specifier}";\nexport const v${index} = m${index};\n`,
    )
    .join("");

const ALLOWED = {
  "web/src/main.ts": importing("./app/start"),
  "web/src/app/start.ts": importing(
    "../team/pages/Team",
    "../billing/pages/Invoice",
    "../shared/format",
  ),
  "web/src/team/rules.ts": importing("../shared/format", "../../../db/ids"),
  "web/src/team/pages/Team.ts": importing("../rules", "../../shared/format"),
  "web/src/team/__tests__/team.test.ts": importing("../pages/Team"),
  "web/src/team/__tests__/support.ts": EXPORTS,
  "web/src/app/route.ts": EXPORTS,
  "web/src/billing/rules.ts": EXPORTS,
  "web/src/billing/pages/Invoice.ts": EXPORTS,
  "web/src/shared/format.ts": EXPORTS,
  "src/server.ts": EXPORTS,
};

const FORBIDDEN = {
  "src/spa-contract.ts": importing("./server"),
  "web/src/team/to-server.ts": importing("../../../src/server"),
  "web/src/team/to-other-domain.ts": importing("../billing/rules"),
  "web/src/team/to-own-page.ts": importing("./pages/Team"),
  "web/src/team/to-app.ts": importing("../app/route"),
  "web/src/team/pages/ToOtherPage.ts": importing("../../billing/pages/Invoice"),
  "web/src/team/__tests__/to-other-domain.ts": importing("../../billing/rules"),
  "web/src/team/to-own-test.ts": importing("./__tests__/support"),
  "web/src/shared/to-domain.ts": importing("../team/rules"),
  "web/src/shared/__tests__/to-domain.ts": importing("../../billing/rules"),
};

it(
  "bun run typecheck は web/src の dir ごとに project を作り、契約と画面から server、domain をまたぐ import、shared から domain、domain から app、domain の logic から page と試験の import を TS6307 で落とし、許した向きの import は通す",
  () => {
    const dir = smallRepo(
      [
        "scripts/typecheck.sh",
        "scripts/web-domain-projects.ts",
        "web/domain-projects/base.json",
        "web/domain-projects/core.json",
      ],
      {
        ...Object.fromEntries(
          core.files.map((file) => [file.replace("../../", ""), EXPORTS]),
        ),
        "scripts/node.d.ts": '/// <reference types="node" />\n',
        ...ALLOWED,
        ...FORBIDDEN,
      },
    );

    expect(rejectedBy(dir, "bash", "scripts/typecheck.sh")).toEqual({
      failed: true,
      rejected: Object.fromEntries(
        Object.keys(FORBIDDEN).map((file) => [file, "TS6307"]),
      ),
    });
  },
  TIMEOUT,
);
