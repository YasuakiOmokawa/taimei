import { spawnSync } from "node:child_process";
import { hash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
const FROZEN_TREE = "web/foldkit";
const LOCK = "web/foldkit-tree.lock.json";

type TreeLock = { readonly tree: string };

const filesInWorkingTree = () => {
  const result = spawnSync(
    "git",
    [
      "ls-files",
      "--cached",
      "--others",
      "--exclude-standard",
      "--deduplicate",
      "-z",
      "--",
      FROZEN_TREE,
    ],
    { cwd: REPO_ROOT, encoding: "utf8" },
  );
  if (result.status !== 0) {
    throw new Error(`git ls-files が失敗した: ${result.stderr}`);
  }
  return result.stdout
    .split("\0")
    .filter((file) => file !== "" && existsSync(path.join(REPO_ROOT, file)))
    .sort();
};

it("凍結した旧い画面 (web/foldkit/) の中身は、stage していない変更も含めて、lock の hash と同じである", () => {
  const lock: TreeLock = JSON.parse(
    readFileSync(path.join(REPO_ROOT, LOCK), "utf8"),
  );
  const tree = hash(
    "sha256",
    filesInWorkingTree()
      .map(
        (file) =>
          `${file} ${hash("sha256", readFileSync(path.join(REPO_ROOT, file)))}`,
      )
      .join("\n"),
  );

  expect(
    tree,
    `${FROZEN_TREE}/ は凍結している。直すのは本番の不具合だけで、同じ直しを web/src/ の対応する file にも入れてから、${LOCK} の tree を ${tree} にする`,
  ).toBe(lock.tree);
});
