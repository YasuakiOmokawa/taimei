import { readFileSync } from "node:fs";
import path from "node:path";

const DOMAIN_PROJECTS = path.resolve(
  import.meta.dirname,
  "../../domain-projects",
);

const core: { readonly files: readonly string[] } = JSON.parse(
  readFileSync(path.join(DOMAIN_PROJECTS, "core.json"), "utf8"),
);

export const CONTRACT_MODULES = core.files
  .map((file) => path.resolve(DOMAIN_PROJECTS, file))
  .sort();
