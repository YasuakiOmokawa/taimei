import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const SERVING_FILE = process.env.QA_SERVING_FILE ?? ".wrangler/qa-serve.json";

export type Serving = {
  readonly runId: string;
  readonly files: string;
  readonly appUrl: string;
  readonly authUrl: string;
  readonly appLog: string;
};

export const readServing = (): Serving | undefined => {
  try {
    return JSON.parse(readFileSync(SERVING_FILE, "utf8"));
  } catch {
    return undefined;
  }
};

export const publishServing = (serving: Serving) => {
  mkdirSync(path.dirname(SERVING_FILE), { recursive: true });
  writeFileSync(SERVING_FILE, JSON.stringify(serving));
  return () => {
    if (readServing()?.runId === serving.runId) {
      rmSync(SERVING_FILE);
    }
  };
};
