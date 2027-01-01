import { withRequestDb } from "@/db/request-db";
import { requireMarkedDatabase } from "./non-production-database";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL が無い");
}

await withRequestDb(databaseUrl, () => {}, requireMarkedDatabase);
console.info("DB に本番以外の DB の印の表がある");
