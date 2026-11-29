import { Context } from "effect";
import type { CompanyScopedDb, UnscopedDb } from "@/db/scoped";

export class Db extends Context.Service<Db, CompanyScopedDb>()(
  "taimei/src/services/Db",
) {}

export class ReadDb extends Context.Service<
  ReadDb,
  Pick<UnscopedDb, "execute">
>()("taimei/src/services/ReadDb") {}
