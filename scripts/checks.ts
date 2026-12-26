export type Job = "lint" | "test" | "e2e";

export const PREPARATIONS = {
  browser: "bash testing/browser.sh",
  build: "bun run build",
  database: "bash testing/postgres.sh",
};

export type Preparation = keyof typeof PREPARATIONS;

export type Check = {
  readonly job: Job;
  readonly command: string;
  readonly needs?: readonly Preparation[];
};

export const CHECKS = {
  audit: { job: "lint", command: "bun run audit:high" },
  lint: { job: "lint", command: "bun run lint" },
  typecheck: { job: "lint", command: "bun run typecheck" },
  bundle: {
    job: "lint",
    command: "bash scripts/bundle.sh production",
    needs: ["build"],
  },
  unit: { job: "test", command: "bunx vitest run", needs: ["database"] },
  e2e: {
    job: "e2e",
    command: "bun testing/e2e.ts",
    needs: ["browser", "database"],
  },
} satisfies Record<string, Check>;
