import { cpSync } from "node:fs";
import path from "node:path";

const [source = "", output = ""] = process.argv
  .slice(2)
  .map((dir) => path.resolve(dir));

const built = await Bun.build({
  entrypoints: [
    "testing/server.ts",
    "db/migrate.ts",
    "db/migrate-manual.ts",
  ].map((file) => path.join(source, file)),
  root: source,
  outdir: output,
  target: "bun",
  minify: true,
  plugins: [
    {
      name: "non-production-redirect-hosts",
      setup: (build) => {
        build.onLoad({ filter: /\/src\/redirect-hosts\.ts$/ }, async () => ({
          contents: await Bun.file(
            path.join(source, "testing/redirect-hosts.ts"),
          ).text(),
          loader: "ts",
        }));
      },
    },
  ],
});
if (!built.success) {
  throw new AggregateError(built.logs, "認証 server をまとめられない");
}
for (const dir of ["drizzle", "web/dist"]) {
  cpSync(path.join(source, dir), path.join(output, dir), { recursive: true });
}
