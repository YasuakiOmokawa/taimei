import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const NON_PRODUCTION = "node_modules/@taimei-code/auth-client-non-production";

const given: Record<string, string | undefined> = {
  ...parseEnv(readFileSync("e2e/taimei-auth.env", "utf8")),
};

const withGivenValues = (template: string) =>
  template.replace(
    /\$\{(\w+)(?::?[-?]([^}]*))?\}/g,
    (_, name: string, fallback: string = "") => given[name] ?? fallback,
  );

const { services } = Bun.YAML.parse(
  readFileSync(`${NON_PRODUCTION}/compose.yml`, "utf8"),
) as {
  services: { "taimei-auth": { environment: Record<string, string> } };
};

const run = (script: string) =>
  Bun.spawn(["bun", script], {
    cwd: process.env.AUTH_BUNDLE,
    env: {
      ...process.env,
      ...Object.fromEntries(
        Object.entries(services["taimei-auth"].environment).map(
          ([name, value]) => [name, withGivenValues(String(value))],
        ),
      ),
      DATABASE_URL: process.env.DATABASE_URL,
    },
    stdio: ["ignore", "inherit", "inherit"],
  });

for (const migration of ["db/migrate.js", "db/migrate-manual.js"]) {
  if ((await run(migration).exited) !== 0) {
    throw new Error(`${migration} が失敗した`);
  }
}
const server = run("testing/server.js");
process.on("SIGTERM", () => server.kill());
process.exit(await server.exited);
