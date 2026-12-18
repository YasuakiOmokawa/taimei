import { execFileSync } from "node:child_process";

export const gitGrepLines = (pattern: string, ...pathspecs: string[]) => {
  try {
    return execFileSync(
      "git",
      ["grep", "--untracked", "-n", "-E", pattern, "--", ...pathspecs],
      { encoding: "utf8" },
    )
      .trim()
      .split("\n");
  } catch (error) {
    if ((error as { status?: number }).status === 1) {
      return [];
    }
    throw error;
  }
};
