import { readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const web = path.join(import.meta.dirname, "../web");

const domains = readdirSync(path.join(web, "src"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((name) => !["app", "shared", "__tests__"].includes(name))
  .sort();

const references = (names: readonly string[]) =>
  names.map((name) => ({ path: `./${name}.json` }));

const project = (
  include: readonly string[],
  uses: readonly string[],
  exclude?: readonly string[],
) => ({
  extends: "./base.json",
  include,
  exclude,
  references: references(uses),
});

const pages = domains.map((domain) => `${domain}.pages`);
const shared = ["core", "shared", "shared.tests"];

const projects = {
  ...Object.fromEntries(
    domains.flatMap((domain) => {
      const root = `../src/${domain}`;
      return [
        [
          domain,
          project(
            [`${root}/**/*.ts`],
            ["shared", "core"],
            [`${root}/pages`, `${root}/**/__tests__`],
          ),
        ],
        [
          `${domain}.pages`,
          project(
            [`${root}/pages/**/*.ts`, `${root}/**/__tests__/**/*.ts`],
            [domain, ...shared],
          ),
        ],
      ];
    }),
  ),
  shared: project(
    ["../src/shared/**/*.ts"],
    ["core"],
    ["../src/shared/**/__tests__"],
  ),
  "shared.tests": project(
    ["../src/shared/**/__tests__/**/*.ts"],
    ["shared", "core"],
  ),
  app: project(
    ["../src/app/**/*.ts", "../src/main.ts"],
    [...domains, ...pages, ...shared],
  ),
};

const index = {
  files: [],
  references: references(["core", ...Object.keys(projects)]),
};

for (const [name, body] of Object.entries({ ...projects, index })) {
  writeFileSync(
    path.join(web, "domain-projects", `${name}.json`),
    `${JSON.stringify(body, null, 2)}\n`,
  );
}
