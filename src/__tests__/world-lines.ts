import { asc } from "drizzle-orm";
import {
  memberSkills,
  skills,
  teamAssignments,
  teams,
} from "@/db/drizzle/schema";
import { SkillId, TeamId } from "@/db/ids";
import {
  createdAtMinute,
  fixtureCompanyId,
  seedAssignment,
  seedLevel,
  seedSkill,
  seedTeam,
} from "@/src/services/__tests__/db/seed";
import type { TestDb } from "@/src/services/__tests__/db/test-db";
import { Level } from "@/src/spa-contract";

export const COMPANIES = {
  A: fixtureCompanyId("world_a"),
  B: fixtureCompanyId("world_b"),
};
export type Company = keyof typeof COMPANIES;

const LEARNING = "学";

export const linesOf = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

const wordsOf = (text = "") => text.split(" ").filter((word) => word !== "");

const placeOf = (line: string) => {
  const [place = "", contents] = line.split(":");
  const [company = "", team = "", userId] = place.split("/");
  return { company: company as Company, team, userId, contents };
};

type Ids = Map<string, string>;

export const seedWorld = async (tx: TestDb, text: string, ids: Ids) => {
  const named = (name: string, id: string) => {
    if (ids.has(name)) {
      throw new Error(`seed の名前が重なっている: ${name}`);
    }
    ids.set(name, id);
  };
  for (const [order, line] of linesOf(text).entries()) {
    const { company, team, userId, contents } = placeOf(line);
    const companyId = COMPANIES[company];
    const createdAt = createdAtMinute(order);
    if (userId === undefined) {
      const teamId = await seedTeam(tx, companyId, team, createdAt);
      named(team, teamId);
      for (const [index, skill] of wordsOf(contents).entries()) {
        const at = createdAtMinute(index);
        named(
          `${team}.${skill}`,
          await seedSkill(tx, companyId, teamId, skill, at),
        );
      }
    } else {
      const teamId = TeamId.make(ids.get(team) ?? "");
      await seedAssignment(tx, companyId, teamId, userId);
      for (const [skill, recorded = ""] of wordsOf(contents).map((word) =>
        word.split("="),
      )) {
        await seedLevel(tx, {
          companyId,
          teamId,
          skillId: SkillId.make(ids.get(`${team}.${skill}`) ?? ""),
          userId,
          level: Level.make(Number(recorded.replace(LEARNING, "")) as Level),
          wantsToLearn: recorded.endsWith(LEARNING),
        });
      }
    }
  }
};

export const worldLinesOf = async (tx: TestDb, ids: Ids) => {
  const companyName = new Map<string, string>(
    Object.entries(COMPANIES).map(([name, id]) => [id, name]),
  );
  const teamRows = await tx.select().from(teams).orderBy(asc(teams.createdAt));
  const skillRows = await tx
    .select()
    .from(skills)
    .orderBy(asc(skills.createdAt), asc(skills.name));
  const assigned = await tx
    .select()
    .from(teamAssignments)
    .orderBy(asc(teamAssignments.userId));
  const recorded = await tx.select().from(memberSkills);
  return teamRows
    .filter(({ companyId }) => companyName.has(companyId))
    .flatMap(({ id: teamId, companyId, name }) => {
      const place = `${companyName.get(companyId)}/${name}`;
      const own = skillRows.filter((skill) => skill.teamId === teamId);
      if (![...ids.values()].includes(teamId)) {
        ids.set(name, teamId);
      }
      const levelsOf = (userId: string) =>
        own.flatMap((skill) =>
          recorded
            .filter((row) => row.skillId === skill.id && row.userId === userId)
            .map(
              ({ level, wantsToLearn }) =>
                `${skill.name}=${level}${wantsToLearn ? LEARNING : ""}`,
            ),
        );
      return [
        [`${place}:`, ...own.map((skill) => skill.name)].join(" "),
        ...assigned
          .filter((row) => row.teamId === teamId)
          .map(({ userId }) =>
            [`${place}/${userId}:`, ...levelsOf(userId)].join(" "),
          ),
      ];
    });
};

export const withNames = (
  text: string,
  ids: Ids,
  shownAs = (name: string) => `{${name}}`,
) =>
  [...ids].reduce(
    (shown, [name, id]) => shown.replaceAll(id, shownAs(name)),
    text,
  );

export const changesBetween = (
  before: readonly string[],
  after: readonly string[],
) => [
  ...before.filter((line) => !after.includes(line)).map((line) => `- ${line}`),
  ...after.filter((line) => !before.includes(line)).map((line) => `+ ${line}`),
];
