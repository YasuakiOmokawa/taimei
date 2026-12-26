import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { repoFiles } from "./repo-files";

const files = repoFiles(".", ":!.claude", ":(exclude,glob)**/.env*");

it("migration の snapshot は、最後の migration の 1 枚だけである (古い snapshot は bun run db:generate が消す)", () => {
  const journal = JSON.parse(
    readFileSync("drizzle/meta/_journal.json", "utf8"),
  );
  const last = String(journal.entries.at(-1).idx).padStart(4, "0");

  expect(files.filter((file) => file.endsWith("_snapshot.json"))).toEqual([
    `drizzle/meta/${last}_snapshot.json`,
  ]);
});

it("web/public/ の外に binary の file が無い (実行 file や画像を commit すると、clone が重くなり差分を読めない)", () => {
  expect(
    files.filter(
      (file) =>
        !file.startsWith("web/public/") && readFileSync(file).includes(0),
    ),
  ).toEqual([]);
});
