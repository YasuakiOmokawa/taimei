import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { onTestFinished } from "vitest";

export const stubCommands = (commands: Readonly<Record<string, string>>) => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "taimei-script-")));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(commands)) {
    writeFileSync(path.join(dir, name), `#!/usr/bin/env bash\n${body}\n`, {
      mode: 0o755,
    });
  }
  return { dir, PATH: `${dir}:${process.env.PATH}` };
};
