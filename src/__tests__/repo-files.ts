import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

export const repoFiles = (...pathspec: readonly string[]) =>
  execFileSync(
    "git",
    [
      ..."ls-files -z --cached --others --exclude-standard --".split(" "),
      ...pathspec,
    ],
    { encoding: "utf8" },
  )
    .split("\0")
    .filter((file) => file !== "" && existsSync(file));
