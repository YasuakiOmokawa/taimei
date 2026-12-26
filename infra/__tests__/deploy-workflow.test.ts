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
          needs: /^ {4}needs: (.*)$/m.exec(job)?.[1],
          environment: /^ {4}environment:(?:\n {6}name:)? (.*)$/m.exec(
            job,
          )?.[1],
          runs: [...job.matchAll(/^ {8}run: (.*)$/gm)].map(([, run]) => run),
        },
      ]),
  );

const ALCHEMY_DEPLOY = "bunx alchemy deploy infra/alchemy.run.ts";

it("deploy は、staging の印の確認、migrate、deploy、smoke の順に通ってから本番の migrate、deploy、binding と secret の確認に進む (本番の job は staging の job を待ち、job ごとに別の Environment の secret を使う)", () => {
  expect(jobsOf(workflow("deploy.yml"))).toEqual({
    staging: {
      environment: "staging",
      runs: [
        "bun install --frozen-lockfile --ignore-scripts",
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
      needs: "staging",
      environment: "Production",
      runs: [
        "bun install --frozen-lockfile --ignore-scripts",
        "bash scripts/build-bundle.sh production",
        "bunx drizzle-kit migrate",
        `${ALCHEMY_DEPLOY} --stage production --yes --no-input`,
        "bun infra/check-worker.ts production",
      ],
    },
  });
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

it("CI の NPM_TOKEN は setup に渡し、setup の中では依存の install だけが受け取る", () => {
  const setup = readFileSync(".github/actions/setup/action.yml", "utf8");
  const receiving = setup
    .split(/^(?= {4}- )/m)
    .filter((step) => step.includes("inputs.npm-token"));

  expect(CI.match(/.*secrets\..*/g)).toEqual([
    "          npm-token: ${{ secrets.NPM_TOKEN }}",
  ]);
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
