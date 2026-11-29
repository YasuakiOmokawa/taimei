import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const gitGrepLines = (pattern: string, ...pathspecs: string[]) => {
  try {
    return execFileSync(
      "git",
      ["grep", "--untracked", "-n", "-E", pattern, "--", ...pathspecs],
      { encoding: "utf8" },
    )
      .trim()
      .split("\n");
  } catch (error) {
    if ((error as { status?: number }).status === 1) return [];
    throw error;
  }
};

describe("staging と本番の差は表の値だけに現れる", () => {
  it("定義は stage の名前で分岐しない", () => {
    expect(
      gitGrepLines('"(staging|production)"', "infra/alchemy.run.ts"),
    ).toEqual([]);
  });

  it("infra は本番の値を写さず wrangler.jsonc から導く", () => {
    expect(
      gitGrepLines(
        'app\\.taimei-code\\.com|auth\\.taimei-code\\.com|src/worker\\.ts|"taimei-auth"',
        "infra",
        ":!infra/__tests__",
      ),
    ).toEqual([]);
  });
});

describe("deploy は定義を通る", () => {
  it("workflow は定義を通らない wrangler の deploy と、取り込みの --adopt を書かない", () => {
    expect(
      gitGrepLines(
        "wrangler deploy( |$)|wrangler versions upload|--adopt",
        ".github/workflows",
      ),
    ).toEqual([]);
  });

  it("deploy の workflow は Worker の名前と URL を infra/stages.ts から引き、直書きしない", () => {
    expect(
      gitGrepLines(
        "taimei-staging|workers\\.dev|app\\.taimei-code\\.com",
        ".github/workflows/deploy.yml",
      ),
    ).toEqual([]);
  });

  it("bundle の出力先と script の旧名 (staging だけの bundle) が残らない", () => {
    expect(
      gitGrepLines(
        "staging-bundle|STAGING_BUNDLE_ENTRY|build-staging-bundle",
        ".",
        ":!infra/__tests__/iac-boundaries.test.ts",
      ),
    ).toEqual([]);
  });
});

const filesOf = (lines: readonly string[]) => [
  ...new Set(lines.map((line) => line.split(":")[0] ?? "")),
];

describe("repos/ (agent が読む Foldkit の source の写し) は本番の build に入らない", () => {
  it("bundle を build する job の checkout は repos/ を除く", () => {
    const workflows = filesOf(
      gitGrepLines(
        "build-bundle\\.sh|bun run build|vite build",
        ".github/workflows",
      ),
    ).map((workflow) => ({
      workflow,
      checkouts: gitGrepLines("uses: actions/checkout@", workflow).length,
      wholeRoot: gitGrepLines("^ +/\\*$", workflow).length,
      withoutRepos: gitGrepLines("^ +!/repos/$", workflow).length,
      nonCone: gitGrepLines("sparse-checkout-cone-mode: false", workflow)
        .length,
    }));

    expect(workflows.map(({ workflow }) => workflow)).toContain(
      ".github/workflows/deploy.yml",
    );
    expect(
      workflows.filter(({ checkouts, wholeRoot, withoutRepos, nonCone }) =>
        [wholeRoot, withoutRepos, nonCone].some((count) => count !== checkouts),
      ),
    ).toEqual([]);
  });
});

type DeployJob = Readonly<{
  header: string;
  steps: readonly string[];
}>;

const deployJobs = (): Readonly<Record<string, DeployJob>> => {
  const [, jobsPart = ""] = readFileSync(
    ".github/workflows/deploy.yml",
    "utf8",
  ).split(/^jobs:\n/m);
  return Object.fromEntries(
    jobsPart
      .split(/^(?= {2}\S)/m)
      .filter((job) => job.trim() !== "")
      .map((job) => {
        const [name = ""] = job.trim().split(":");
        const [header = "", ...steps] = job.split(/^(?= {6}- name: )/m);
        return [name, { header, steps }];
      }),
  );
};

const jobOf = (name: string) => {
  const job = deployJobs()[name];
  if (job === undefined) throw new Error(`deploy.yml に job ${name} が無い`);
  return job;
};

const positionOf = (job: DeployJob, marker: string) => {
  const positions = job.steps.flatMap((step, index) =>
    step.includes(marker) ? [index] : [],
  );
  expect(positions, `${marker} の step は 1 つだけ`).toHaveLength(1);
  return positions[0] ?? -1;
};

const MARK_CHECK = "bun testing/check-staging-database.ts";
const MIGRATE = "bunx drizzle-kit migrate";
const ALCHEMY_DEPLOY = "bunx alchemy deploy infra/alchemy.run.ts";
const STAGING_SMOKE = "bash scripts/staging-smoke.sh";
const CHECK_WORKER = "bun infra/check-worker.ts production";

describe("deploy は本番を守る順に進む", () => {
  it("staging の job は、印の無い DB に migrate しないよう、印の確認の後に migrate する", () => {
    const staging = jobOf("staging");
    expect(positionOf(staging, MARK_CHECK)).toBeLessThan(
      positionOf(staging, MIGRATE),
    );
  });

  it("どの job も、Worker が読む関数を migration が作るので、migrate の後に deploy する", () => {
    for (const job of [jobOf("staging"), jobOf("Deploy")]) {
      expect(positionOf(job, MIGRATE)).toBeLessThan(
        positionOf(job, ALCHEMY_DEPLOY),
      );
    }
  });

  it("staging の job は、deploy した Worker を smoke する", () => {
    const staging = jobOf("staging");
    expect(positionOf(staging, ALCHEMY_DEPLOY)).toBeLessThan(
      positionOf(staging, STAGING_SMOKE),
    );
  });

  it("本番の job は、staging の smoke を通るまで本番に出さないよう staging の job を待ち、deploy の後に binding と secret を確かめる", () => {
    const production = jobOf("Deploy");
    expect(production.header).toMatch(/^ {4}needs: staging$/m);
    expect(positionOf(production, ALCHEMY_DEPLOY)).toBeLessThan(
      positionOf(production, CHECK_WORKER),
    );
  });

  it.each([
    ["staging", "staging", "staging"],
    ["Deploy", "Production", "production"],
  ])(
    "job %s は Environment %s の secret で、stage %s に deploy する",
    (job, environment, stage) => {
      const { header, steps } = jobOf(job);
      expect(header).toMatch(
        new RegExp(
          `^ {4}environment:(?: | *\\n {6}name: )${environment}$`,
          "m",
        ),
      );
      expect(steps[positionOf(jobOf(job), ALCHEMY_DEPLOY)]).toContain(
        `--stage ${stage} `,
      );
    },
  );
});
