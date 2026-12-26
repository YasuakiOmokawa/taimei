import { CompanyId } from "@taimei-code/auth-client/consumer-api";
import { and, inArray, lte, sql } from "drizzle-orm";
import { Effect, Match } from "effect";
import { teamAssignments, teams } from "@/db/drizzle/schema";
import { companyFilter, type UnscopedDb, withCompanyScope } from "@/db/scoped";
import {
  type CompanyTeamList,
  writeTeamList,
} from "@/src/services/company-team-list";
import { Db } from "@/src/services/db-service";
import type { CheckMemberships } from "./membership-answer";
import { reportError } from "./report-error";

export type PurgeReport = {
  deletedCompanyIds: string[];
  removedAssignments: number;
  skippedCompanyIds: string[];
};

export const purgeDeparted = async ({
  db,
  checkMemberships,
  teamListOf,
  startedAt,
}: {
  db: UnscopedDb;
  checkMemberships: CheckMemberships;
  teamListOf: (companyId: CompanyId) => CompanyTeamList["Service"];
  startedAt: Date;
}): Promise<PurgeReport> => {
  const report: PurgeReport = {
    deletedCompanyIds: [],
    removedAssignments: 0,
    skippedCompanyIds: [],
  };

  const writeList = <A>(
    companyId: CompanyId,
    write: (tx: Db["Service"]) => Promise<A>,
  ) =>
    Effect.runPromise(
      writeTeamList(
        db,
        teamListOf(companyId),
        Db.use((tx) => Effect.promise(() => write(tx))),
      ),
    );

  const purgeCompany = async (companyId: CompanyId) => {
    const userIds = await withCompanyScope(db, companyId, async (tx) =>
      (
        await tx
          .selectDistinct({ userId: teamAssignments.userId })
          .from(teamAssignments)
          .where(companyFilter(teamAssignments, companyId))
      ).map((row) => row.userId),
    );
    const answer = await checkMemberships({ companyId, userIds });
    const skip = (cause: unknown) => {
      reportError(
        new Error(`checkMemberships failed: ${companyId}`, { cause }),
      );
      report.skippedCompanyIds.push(companyId);
    };
    await Match.valueTags(answer, {
      Unknown: async ({ cause }) => skip(cause),
      NotFound: async () => skip(new Error("checkMemberships: NotFound")),
      Deleted: async () => {
        if (!(await Effect.runPromise(teamListOf(companyId).cleared))) {
          throw new Error("DO の一覧を消せないので、行を消さずに次の回を待つ");
        }
        await writeList(companyId, (tx) =>
          tx.delete(teams).where(companyFilter(teams, companyId)),
        );
        report.deletedCompanyIds.push(companyId);
      },
      Active: async ({ memberUserIds }) => {
        const members = new Set(memberUserIds);
        const departed = userIds.filter((userId) => !members.has(userId));
        if (departed.length === 0) {
          return;
        }
        const removed = await writeList(companyId, (tx) =>
          tx
            .delete(teamAssignments)
            .where(
              and(
                companyFilter(teamAssignments, companyId),
                inArray(teamAssignments.userId, departed),
                lte(teamAssignments.createdAt, startedAt),
              ),
            )
            .returning({ userId: teamAssignments.userId }),
        );
        report.removedAssignments += removed.length;
      },
    });
  };

  const { rows } = await db.execute<{ company_id: string }>(
    sql`select company_id from company_ids_with_teams() as company_id`,
  );
  // ponytail: Service Binding は 1 起動 32 回までで、チームを持つ事業所が約 31 を超えると後ろの事業所を毎回飛ばす。超えたら taimei-auth に複数の事業所を 1 回で照合する RPC を足す
  for (const { company_id: companyId } of rows) {
    try {
      await purgeCompany(CompanyId.make(companyId));
    } catch (cause) {
      reportError(new Error(`purgeDeparted failed: ${companyId}`, { cause }));
      report.skippedCompanyIds.push(companyId);
    }
  }
  return report;
};
