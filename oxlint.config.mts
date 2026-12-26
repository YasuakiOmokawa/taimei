import { defineConfig } from "oxlint";
import plugin from "./lint/oxlint-plugin.mts";

export default defineConfig({
  plugins: ["typescript", "unicorn", "oxc", "import"],
  jsPlugins: [{ name: "taimei", specifier: "./lint/oxlint-plugin.mts" }],
  categories: { correctness: "error" },
  ignorePatterns: [".claude/**"],
  rules: {
    curly: ["error", "all"],
    "no-unused-vars": [
      "error",
      {
        argsIgnorePattern: "^_",
        varsIgnorePattern: "^_",
        caughtErrorsIgnorePattern: "^_",
        ignoreRestSiblings: true,
      },
    ],
    "typescript/no-explicit-any": "error",
    ...Object.fromEntries(
      Object.keys(plugin.rules).map((name) => [
        `taimei/${name}`,
        "error" as const,
      ]),
    ),
  },
  overrides: [
    {
      files: ["web/**"],
      excludeFiles: ["web/src/**/__tests__/**"],
      rules: {
        "typescript/consistent-type-assertions": [
          "error",
          { assertionStyle: "never" },
        ],
      },
    },
    {
      files: ["**/__tests__/**", "**/*.test.ts", "**/*.spec.ts", "e2e/**"],
      rules: { "typescript/no-explicit-any": "off", "require-yield": "off" },
    },
  ],
});
