import { readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

const NON_PRODUCTION = "node_modules/@taimei-code/auth-client-non-production";
const SERVER = path.resolve("node_modules/.taimei-auth");

const given = {
  ...parseEnv(readFileSync("e2e/taimei-auth.env", "utf8")),
  ...process.env,
};

const withGivenValues = (template) =>
  String(template).replace(
    /\$\{(\w+)(?::?[-?]([^}]*))?\}/g,
    (_, name, fallback = "") => given[name] ?? fallback,
  );

const { services } = Bun.YAML.parse(
  readFileSync(`${NON_PRODUCTION}/compose.yml`, "utf8"),
);
const environment = Object.fromEntries(
  Object.entries(services["taimei-auth"].environment).map(([name, value]) => [
    name,
    withGivenValues(value),
  ]),
);

const run = (script) =>
  Bun.spawn(["bun", script], {
    cwd: SERVER,
    env: {
      ...process.env,
      ...environment,
      DATABASE_URL: process.env.DATABASE_URL,
    },
    stdio: ["ignore", "inherit", "inherit"],
  });

for (const migration of ["db/migrate.js", "db/migrate-manual.js"]) {
  if ((await run(migration).exited) !== 0) {
    throw new Error(`${migration} が失敗した`);
  }
}
console.log(`AT auth-start ${new Date().toISOString().slice(11, 23)}`);
process.exit(await run("testing/server.js").exited);
