import { expectTypeOf, it } from "vitest";
import type { UnscopedDb } from "@/db/scoped";
import type { purgeDeparted } from "@/src/lib/purge-departed";
import type { writeInCompanyScope } from "../company-scope";
import type { Db, ReadDb } from "../db-service";
import type { findTeam } from "../team-queries";

it("事業所の scope の外の接続は、Db の Service とチームを読む関数に渡せない (bun run typecheck で見る)", () => {
  expectTypeOf<UnscopedDb>().not.toExtend<Db["Service"]>();
  expectTypeOf<UnscopedDb>().not.toExtend<Parameters<typeof findTeam>[0]>();
});

it("自分で scope を開く口 (ReadDb・writeInCompanyScope・purgeDeparted) は、scope の外の接続を受ける (bun run typecheck で見る)", () => {
  expectTypeOf<UnscopedDb>().toExtend<ReadDb["Service"]>();
  expectTypeOf<UnscopedDb>().toExtend<
    Parameters<typeof writeInCompanyScope>[0]
  >();
  expectTypeOf<UnscopedDb>().toExtend<
    Parameters<typeof purgeDeparted>[0]["db"]
  >();
});
