import { Context } from "effect";
import type { CompanyReads, CompanyRows } from "@/db/scoped";

export class Db extends Context.Service<Db, CompanyRows>()(
  "taimei/src/services/Db",
) {}

export class ReadDb extends Context.Service<ReadDb, CompanyReads>()(
  "taimei/src/services/ReadDb",
) {}
