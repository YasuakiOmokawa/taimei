import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..");
const SLOW_TEST_TIMEOUT = 180_000;

const run = (cwd: string, command: string, ...args: readonly string[]) =>
  spawnSync(command, args, { cwd, encoding: "utf8" });

const gitLines = (args: readonly string[]) => {
  const result = run(REPO_ROOT, "git", ...args);
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  }
  return result.stdout.split("\n").filter((line) => line !== "");
};

const gitGrepLines = (
  flags: readonly string[],
  pattern: string,
  ...pathspecs: readonly string[]
) =>
  gitLines([
    "grep",
    "--untracked",
    "-n",
    ...flags,
    "-E",
    pattern,
    "--",
    ...pathspecs,
  ]);

const readRepoFile = (file: string) =>
  readFileSync(path.join(REPO_ROOT, file), "utf8");

const temporaryDirs: string[] = [];
afterAll(() => {
  for (const dir of temporaryDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const SKIPPED_IN_COPY = new Set([".git", "repos", "web", "node_modules"]);
const SKIPPED_IN_WEB_COPY = new Set(["dist", "tsconfig.tsbuildinfo"]);

const repoCopy = () => {
  const copy = mkdtempSync(path.join(tmpdir(), "taimei-671-687-"));
  temporaryDirs.push(copy);
  for (const entry of readdirSync(REPO_ROOT)) {
    if (SKIPPED_IN_COPY.has(entry)) {
      continue;
    }
    const source = path.join(REPO_ROOT, entry);
    const target = path.join(copy, entry);
    if (statSync(source).isFile()) {
      copyFileSync(source, target);
    } else {
      symlinkSync(source, target);
    }
  }
  cpSync(path.join(REPO_ROOT, "web"), path.join(copy, "web"), {
    recursive: true,
    filter: (source) => !SKIPPED_IN_WEB_COPY.has(path.basename(source)),
  });
  mkdirSync(path.join(copy, "node_modules"));
  for (const entry of readdirSync(path.join(REPO_ROOT, "node_modules"))) {
    if (entry !== ".cache") {
      symlinkSync(
        path.join(REPO_ROOT, "node_modules", entry),
        path.join(copy, "node_modules", entry),
      );
    }
  }
  return copy;
};

const writeInto = (copy: string, file: string, source: string) => {
  mkdirSync(path.dirname(path.join(copy, file)), { recursive: true });
  writeFileSync(path.join(copy, file), source);
};

const typecheckIn = (copy: string) => {
  const result = run(copy, "bun", "run", "typecheck");
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
  };
};

const ts6307LinesOf = (output: string, file: string) =>
  output
    .split("\n")
    .filter((line) => line.startsWith(file) && line.includes("TS6307"));

const crossDomainFixtures = [
  {
    file: "web/src/privacy/acceptance-fixture-privacy-to-dashboard.ts",
    source:
      'import { levelFromSelectValue } from "../dashboard/level";\nexport const fixture = levelFromSelectValue;\n',
  },
  {
    file: "web/src/dashboard/acceptance-fixture-dashboard-to-privacy.ts",
    source:
      'import * as facts from "../privacy/facts";\nexport const fixture = facts;\n',
  },
  {
    file: "web/src/landing/acceptance-fixture-landing-to-privacy.ts",
    source:
      'import * as facts from "../privacy/facts";\nexport const fixture = facts;\n',
  },
];

const sharedToDomainFixture = {
  file: "web/src/shared/acceptance-fixture-shared-to-dashboard.ts",
  source:
    'import { levelFromSelectValue } from "../dashboard/level";\nexport const fixture = levelFromSelectValue;\n',
};

describe("#671 web の domain の境界の型", () => {
  let violations: ReturnType<typeof typecheckIn> | undefined;
  const typecheckWithViolations = () => {
    if (violations === undefined) {
      const copy = repoCopy();
      for (const fixture of [...crossDomainFixtures, sharedToDomainFixture]) {
        writeInto(copy, fixture.file, fixture.source);
      }
      violations = typecheckIn(copy);
    }
    return violations;
  };

  it.each(crossDomainFixtures)(
    "AC-001 domain の file が別の domain の file を import すると、bun run typecheck がその file の TS6307 を出して落ちる ($file)",
    ({ file }) => {
      const result = typecheckWithViolations();

      expect(result.status).not.toBe(0);
      expect(ts6307LinesOf(result.output, file)).not.toEqual([]);
    },
    SLOW_TEST_TIMEOUT,
  );

  it(
    "AC-002 shared の file が domain の file を import すると、bun run typecheck がその file の TS6307 を出して落ちる",
    () => {
      const result = typecheckWithViolations();

      expect(result.status).not.toBe(0);
      expect(
        ts6307LinesOf(result.output, sharedToDomainFixture.file),
      ).not.toEqual([]);
    },
    SLOW_TEST_TIMEOUT,
  );

  it(
    "AC-003 domain の file から shared と契約を import する file を足しても、bun run typecheck は通る",
    () => {
      const copy = repoCopy();
      writeInto(
        copy,
        "web/src/dashboard/acceptance-fixture-dashboard-to-shared.ts",
        'import { SESSION_HEADER } from "../../../src/spa-contract";\nimport * as leaveSpa from "../shared/leave-spa";\nexport const fixture = { SESSION_HEADER, leaveSpa };\n',
      );

      const result = typecheckIn(copy);

      expect(result.output).not.toContain("error TS");
      expect(result.status).toBe(0);
    },
    SLOW_TEST_TIMEOUT,
  );

  it(
    "AC-005 vitest の web の project は、web/src の .test.tsx を拾わず、同じ所の .test.ts を拾う",
    () => {
      const copy = repoCopy();
      const testSource = 'it("fixture", () => {});\n';
      writeInto(copy, "web/src/acceptance-fixture.test.tsx", testSource);
      writeInto(copy, "web/src/acceptance-fixture.test.ts", testSource);

      const result = run(
        copy,
        "bunx",
        "vitest",
        "list",
        "--project",
        "web",
        "--filesOnly",
      );
      const output = `${result.stdout}${result.stderr}`;

      expect({
        tsx: output.includes("acceptance-fixture.test.tsx"),
        ts: output.includes("acceptance-fixture.test.ts"),
      }).toEqual({ tsx: false, ts: true });
    },
    SLOW_TEST_TIMEOUT,
  );
});

const ADR_DIR = "docs/adr";
const adrFileNumbered = (number: string) =>
  readdirSync(path.join(REPO_ROOT, ADR_DIR)).filter(
    (file) => file.startsWith(`${number}-`) && file.endsWith(".md"),
  );
const adr0012 = () => {
  const [file] = adrFileNumbered("0012");
  return file === undefined ? "" : readRepoFile(path.join(ADR_DIR, file));
};

describe("#687 ADR-0012", () => {
  it("AC-006 docs/adr に番号 0012 の ADR が在る", () => {
    expect(adrFileNumbered("0012")).toHaveLength(1);
  });

  it.each(["0006", "0007"])(
    "AC-007 ADR-%s は ADR-0012 を名指しする",
    (number) => {
      const [file] = adrFileNumbered(number);

      expect(
        file === undefined
          ? ""
          : readRepoFile(path.join(ADR_DIR, file)).includes("ADR-0012"),
      ).toBe(true);
    },
  );

  it("AC-008 ADR-0012 は、移行の前の JS の大きさと、移行の後の公開ページが読む JS と合計を、圧縮前と gzip で書く", () => {
    const adr = adr0012();

    expect({
      before: adr.includes("588,978"),
      beforeGzip: adr.includes("190,766"),
      uncompressed: adr.includes("圧縮前"),
      gzip: adr.includes("gzip"),
      publicPages: adr.includes("公開ページ"),
      total: adr.includes("合計"),
    }).toEqual({
      before: true,
      beforeGzip: true,
      uncompressed: true,
      gzip: true,
      publicPages: true,
      total: true,
    });
  });

  it("AC-009 ADR-0012 は taimei-auth の ADR-0023 を名指しし、application の分け方・prerender・cache・oxlint を話題にする", () => {
    const adr = adr0012();

    expect({
      foldkitChoice: adr.includes("taimei-auth") && adr.includes("ADR-0023"),
      applications: adr.includes("application"),
      prerender: adr.includes("prerender"),
      cache: adr.includes("cache"),
      oxlint: adr.includes("oxlint"),
    }).toEqual({
      foldkitChoice: true,
      applications: true,
      prerender: true,
      cache: true,
      oxlint: true,
    });
  });
});

const DOM_ADOPTING_START = ["hyd", "rat"].join("");

describe("#687 e2e の記述", () => {
  it("AC-012 e2e/tests の spec に React・TanStack・Router の名前を書かない", () => {
    expect(gitGrepLines(["-i"], "react|tanstack|router", "e2e/tests")).toEqual(
      [],
    );
  });

  it("AC-014 e2e/README.md に、描画済みの DOM を引き継いで起動する語を書かない", () => {
    expect(gitGrepLines(["-i"], DOM_ADOPTING_START, "e2e/README.md")).toEqual(
      [],
    );
  });
});
