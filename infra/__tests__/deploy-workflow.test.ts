import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { CHECKS } from "@/scripts/checks";

const WORKFLOWS = ".github/workflows";

const workflow = (name: string) => readFileSync(`${WORKFLOWS}/${name}`, "utf8");

const jobsOf = (yaml: string) =>
  Object.fromEntries(
    (yaml.split(/^jobs:\n/m)[1] ?? "")
      .split(/^(?= {2}\S)/m)
      .filter((job) => job.trim() !== "")
      .map((job) => [
        job.trim().split(":")[0],
        {
          runsOn: /^ {4}runs-on: (.*)$/m.exec(job)?.[1],
          needs: /^ {4}needs: (.*)$/m.exec(job)?.[1],
          environment: /^ {4}environment:(?:\n {6}name:)? (.*)$/m.exec(
            job,
          )?.[1],
          uses: [...job.matchAll(/^ {6}[- ] .*?\buses: ([^@\s]+)/gm)].map(
            ([, action]) => action,
          ),
          runs: [...job.matchAll(/^ {8}run: (.*)$/gm)].map(([, run]) => run),
        },
      ]),
  );

const ALCHEMY_DEPLOY = "bunx alchemy deploy infra/alchemy.run.ts";
const SETUP = "./.github/actions/setup";
const CHECKOUT_AND_SETUP = ["actions/checkout", SETUP];
const RUNNER = "ubuntu-26.04";

it("deploy は、staging の印の確認、migrate、deploy、smoke の順に通ってから本番の migrate、deploy、binding と secret の確認に進む (本番の job は staging の job を待ち、job ごとに別の Environment の secret を使う)", () => {
  expect(jobsOf(workflow("deploy.yml"))).toEqual({
    staging: {
      runsOn: RUNNER,
      environment: "staging",
      uses: CHECKOUT_AND_SETUP,
      runs: [
        'bun infra/stage-outputs.ts staging >> "$GITHUB_OUTPUT"',
        "bash scripts/build-bundle.sh staging",
        "bun testing/check-staging-database.ts",
        "bunx drizzle-kit migrate",
        `${ALCHEMY_DEPLOY} --stage staging --yes --no-input`,
        "|",
        'bash scripts/staging-smoke.sh "$BASE_URL" "$AUTH_URL" "$VERSION_ID"',
      ],
    },
    Deploy: {
      runsOn: RUNNER,
      needs: "staging",
      environment: "Production",
      uses: CHECKOUT_AND_SETUP,
      runs: [
        "bash scripts/build-bundle.sh production",
        "bunx drizzle-kit migrate",
        `${ALCHEMY_DEPLOY} --stage production --yes --no-input`,
        "bun infra/check-worker.ts production",
      ],
    },
  });
});

it("setup を使う job は、どれも CI と同じ版の OS で動く (setup は image の Node.js の版が違うと止まるので、版がずれると、CI が通った変更の deploy だけが止まる)", () => {
  const runners = readdirSync(WORKFLOWS)
    .flatMap((name) => Object.values(jobsOf(workflow(name))))
    .filter(({ uses }) => uses.includes(SETUP))
    .map(({ runsOn }) => runsOn?.replace(/-arm$/, ""));

  expect([...new Set(runners)]).toEqual([RUNNER]);
});

it("どの workflow も、定義を通らない wrangler の deploy と、資源を取り込む --adopt を書かない", () => {
  expect(
    readdirSync(WORKFLOWS).filter((name) =>
      /wrangler deploy( |$)|wrangler versions upload|--adopt/m.test(
        workflow(name),
      ),
    ),
  ).toEqual([]);
});

const CI = workflow("ci.yml");

it("ci.yml の matrix は検査の表の job と一致し、どの job も表の検査を流す (片方だけに足すと、CI で流れない検査か、流すものの無い job ができる)", () => {
  const matrix = /^ {8}job: \[(.*)\]$/m.exec(CI)?.[1]?.split(", ") ?? [];
  expect(matrix.toSorted()).toEqual(
    [...new Set(Object.values(CHECKS).map(({ job }) => job))].toSorted(),
  );
  expect(CI).toMatch(/^ {4}name: \$\{\{ matrix\.job \}\}$/m);
  expect(CI).toMatch(
    /^ {6}- run: bun run check --job \$\{\{ matrix\.job \}\}$/m,
  );
  expect(CI).toMatch(/^ {2}pull_request:$/m);
});

it("NPM_TOKEN は setup にだけ渡し、setup の中では依存の install だけが受け取る", () => {
  const passed = "          npm-token: ${{ secrets.NPM_TOKEN }}";
  const setup = readFileSync(".github/actions/setup/action.yml", "utf8");
  const receiving = setup
    .split(/^(?= {4}- )/m)
    .filter((step) => step.includes("inputs.npm-token"));

  expect(CI.match(/.*secrets\..*/g)).toEqual([passed]);
  expect(
    readdirSync(WORKFLOWS).flatMap(
      (name) => workflow(name).match(/.*NPM_TOKEN.*/g) ?? [],
    ),
  ).toEqual([passed, passed, passed, passed]);
  expect(receiving).toHaveLength(1);
  expect(receiving[0]).toMatch(/^ {6}run: timeout 20 bun install /m);
});

it("検査の表の lint の job は、本番の bundle を build する (build できない変更を merge の前に止める)", () => {
  expect(CHECKS.bundle).toEqual({
    job: "lint",
    command: "bash scripts/bundle.sh production",
    needs: ["build"],
  });
});
