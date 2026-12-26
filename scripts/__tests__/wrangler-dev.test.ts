import { spawnSync } from "node:child_process";
import { cpSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { stubCommands } from "./stub-commands";

const WRANGLER_DEV = path.resolve(import.meta.dirname, "../wrangler-dev.sh");

it("wrangler dev は node で wrangler.js を直に起こし (bun の上では要求に応答しない)、入口は testing/local-worker.ts、--local-upstream を手元の URL にし (無いと request.url と Origin が本番の host になる)、値を複数とる --env-file は最後に置く", () => {
  const { dir: repo, PATH } = stubCommands(
    Object.fromEntries(
      ["node", "bun", "bunx"].map((name) => [name, `echo "${name} $*"`]),
    ),
  );
  cpSync(WRANGLER_DEV, path.join(repo, "scripts/wrangler-dev.sh"));

  const { stdout } = spawnSync("bash", ["scripts/wrangler-dev.sh", "--extra"], {
    cwd: repo,
    encoding: "utf8",
    env: { PATH, PORT: "3999" },
  });

  expect(stdout).toBe(
    "node node_modules/wrangler/bin/wrangler.js dev testing/local-worker.ts --extra --ip 0.0.0.0 --port 3999 --local-upstream localhost:3999 --env-file .wrangler/dev.env\n",
  );
});
