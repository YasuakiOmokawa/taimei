import { readFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
import { readServing } from "./serving";

const START_FIRST = "bun run qa:serve で起動してから流す";

const serving = readServing();
if (serving === undefined) {
  throw new Error(`qa:serve が動いていない。${START_FIRST}`);
}
const { appUrl, appLog } = serving;

const REPORT = /^.*purge-departed (?:\{[^}]*\}|.*)$/gm;
const reports = () => readFileSync(appLog, "utf8").match(REPORT) ?? [];

const before = reports().length;
const { status } = await fetch(
  `http://127.0.0.1:${new URL(appUrl).port}/cdn-cgi/handler/scheduled?cron=17+*+*+*+*`,
  { signal: AbortSignal.timeout(30_000) },
).catch((cause) => {
  throw new Error(
    `${appUrl} の定期処理を起こせない。${START_FIRST} (${appLog})`,
    { cause },
  );
});
if (status !== 200) {
  throw new Error(`定期処理が ${status} で終わった (${appLog})`);
}

const deadline = Date.now() + 5_000;
while (reports().length === before) {
  if (Date.now() > deadline) {
    throw new Error(`purge-departed の行が出ない (${appLog})`);
  }
  await setTimeout(50);
}
console.log(reports().slice(before).join("\n"));
