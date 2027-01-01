import { drizzle } from "drizzle-orm/node-postgres";
import { Effect } from "effect";
import { expect, it } from "vitest";
import * as schema from "@/db/drizzle/schema";
import { SkillId, TeamId } from "@/db/ids";
import { type RunPoints, runPointsOn } from "..";
import { fixtureCompanyId } from "./db/seed";
import { emptyTeamListOf, sessionIn } from "./request";

const SESSION = sessionIn(fixtureCompanyId("statements"), "OWNER");
const TEAM = TeamId.make("11111111-1111-4111-8111-111111111111");
const SKILL = SkillId.make("22222222-2222-4222-8222-222222222222");

const answering = () => {
  const sent: string[] = [];
  const query = async ({ text }: { text: string }) => {
    sent.push(text.split(/ ?[($]/)[0] ?? text);
    return { rows: text.includes(" as result") ? [{ result: {} }] : [[TEAM]] };
  };
  return { sent, db: drizzle({ query } as never, { schema }) };
};

type Operation = (run: RunPoints) => Effect.Effect<unknown, unknown>;

const SCOPED = ["begin", "select set_config"];
const BUMPED = ["select bump_company_team_list", "commit"];
const FIND_TEAM = 'select "id" from "teams" where';

it.each<[string, Operation, string[]]>([
  [
    "チームの作成",
    (run) => run.teamManagement((teams) => teams.createTeam("開発")),
    [...SCOPED, 'insert into "teams"', ...BUMPED],
  ],
  [
    "改名",
    (run) => run.teamManagement((teams) => teams.renameTeam(TEAM, "営業")),
    [...SCOPED, 'update "teams" set "name" =', ...BUMPED],
  ],
  [
    "スキルの追加",
    (run) => run.teamManagement((teams) => teams.addSkill(TEAM, "設計")),
    [...SCOPED, FIND_TEAM, 'insert into "skills"', ...BUMPED],
  ],
  [
    "自分のレベルの保存",
    (run) =>
      run.myLevels((mine) =>
        mine.save(TEAM, [{ skillId: SKILL, level: 1, wantsToLearn: false }]),
      ),
    [...SCOPED, FIND_TEAM, 'insert into "member_skills"', "commit"],
  ],
])(
  "%s は、この順の文だけを流す (DB との往復は 1 文 75〜90 ms)",
  async (_, operation, statements) => {
    const { sent, db } = answering();

    const run = runPointsOn(db, emptyTeamListOf)(SESSION);

    await Effect.runPromise(Effect.ignore(operation(run)));

    expect(sent).toEqual(statements);
  },
);
