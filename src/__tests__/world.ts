import type { Member, Role } from "@taimei-code/auth-client/consumer-api";
import { sql } from "drizzle-orm";
import { expect, it as test, vi } from "vitest";
import {
  dbInRollback,
  functionValue,
  type TestDb,
  withRollbackDb,
} from "@/src/services/__tests__/db/test-db";
import {
  captureReports,
  emptyTeamListStore,
} from "@/src/services/__tests__/request";
import type { TeamListStore } from "@/src/services/team-list-store";
import { createApp, type Env } from "../app";
import { SessionVerdict } from "../auth";
import { testEnv } from "./test-env";
import {
  COMPANIES,
  type Company,
  changesBetween,
  linesOf,
  seedWorld,
  withNames,
  worldLinesOf,
} from "./world-lines";

vi.mock("@/db/drizzle/client", async () => ({
  db: (await import("@/src/services/__tests__/db/test-db")).dbInRollback,
}));

export const appFor = createApp;

const ORIGIN = "http://app.example";

const MEMBERS: readonly Member[] = [
  { userId: "u_1", name: "山田", email: "yamada@example.com", role: "MEMBER" },
  { userId: "u_2", name: "鈴木", email: "suzuki@example.com", role: "ADMIN" },
  { userId: "u_3", name: " ", email: "tanaka@example.com", role: "OWNER" },
];

export const signedInAs = (
  role: Role,
  company: Company = "A",
  members = MEMBERS,
) =>
  SessionVerdict.SignedIn({
    answer: {
      user: { id: "u_1", name: "山田" },
      currentCompany: { companyId: COMPANIES[company], role },
      members,
      justSignedUp: false,
    },
  });

export const OWNER = signedInAs("OWNER");
const ADMIN = signedInAs("ADMIN");
export const MEMBER = signedInAs("MEMBER");

const openWorld = async (
  tx: TestDb,
  seeded: string,
  overrides: Partial<Env>,
) => {
  const ids = new Map<string, string>();
  await seedWorld(tx, seeded, ids);
  const lists = new Map<string, TeamListStore>();
  const env = testEnv({
    COMPANY_TEAM_LIST: {
      getByName: (companyId) => {
        const list = lists.get(companyId) ?? emptyTeamListStore();
        lists.set(companyId, list);
        return list;
      },
    },
    ...overrides,
  });
  const reports = captureReports();
  const execute = vi.spyOn(dbInRollback, "execute");
  const transaction = vi.spyOn(dbInRollback, "transaction");

  const withIds = (text: string) =>
    text.replace(
      /\{(\^?)([^{}"]+)\}/g,
      (written, upper: string, name: string) => {
        const id = ids.get(name);
        if (id === undefined) {
          throw new Error(`seed に無い名前: ${written}`);
        }
        return upper ? id.toUpperCase() : id;
      },
    );
  const respond = async (
    session: SessionVerdict,
    line: string,
    headers: Readonly<Record<string, string>> = {},
    signal?: AbortSignal,
  ) => {
    const [, method, path, body] =
      /^(\S+) (\S+)(?: (.*))?$/s.exec(withIds(line)) ?? [];
    return createApp(async () => session).request(
      `${ORIGIN}${path}`,
      {
        ...(method !== undefined && { method }),
        ...(body !== undefined && { body }),
        ...(signal && { signal }),
        headers: {
          Cookie: "cookie-the-fake-session-does-not-read",
          Origin: ORIGIN,
          ...(body !== undefined && { "Content-Type": "application/json" }),
          ...headers,
        },
      },
      env,
    );
  };

  const staleLists = async () => {
    const stale: string[] = [];
    for (const [company, companyId] of Object.entries(COMPANIES)) {
      const listed = lists.get(companyId)?.read(env.CF_VERSION_METADATA.id);
      const inDb = await functionValue(
        tx,
        sql`company_team_list(${companyId})`,
      );
      if (
        listed !== undefined &&
        JSON.stringify(listed) !== JSON.stringify(inDb)
      ) {
        stale.push(`${company} の DO の一覧が DB と違う`);
      }
    }
    return stale;
  };

  return {
    env,
    respond,
    execute,
    transaction,
    runSql: (statement: string) => tx.execute(sql.raw(statement)),
    outcomeOf: async (
      session: SessionVerdict,
      line: string,
      headers?: Readonly<Record<string, string>>,
    ) => {
      const before = await worldLinesOf(tx, ids);
      execute.mockClear();
      transaction.mockClear();
      reports.mockClear();
      const response = await respond(session, line, headers);
      const statements =
        transaction.mock.calls.length > 0
          ? "transaction"
          : `${execute.mock.calls.length} 文`;
      const body = await response.text();
      const after = await worldLinesOf(tx, ids);
      return [
        withNames(`${response.status} (${statements}) ${body}`, ids).trimEnd(),
        ...changesBetween(before, after),
        ...reports.mock.calls.map(([error]) => `報告 ${String(error)}`),
        ...(await staleLists()),
      ].join("\n");
    },
  };
};

export type World = Awaited<ReturnType<typeof openWorld>>;

export const it = (
  title: string,
  seeded: string,
  body: (world: World) => Promise<void>,
  overrides: Partial<Env> = {},
) =>
  test(title, () =>
    withRollbackDb(async (tx) => body(await openWorld(tx, seeded, overrides))),
  );

const SESSIONS: Readonly<Record<string, SessionVerdict>> = {
  OWNER,
  ADMIN,
  MEMBER,
  "OWNER@B": signedInAs("OWNER", "B"),
};

export const itAnswers = (
  seeded: string,
  script: string,
  { setup = [], ...overrides }: Partial<Env> & { setup?: string[] } = {},
) => {
  for (const scene of script.split(/\n\s*\n/)) {
    const [title, asked = "", ...outcome] = linesOf(scene);
    const [, role = "", request = ""] = /^(\S+) (.*)$/.exec(asked) ?? [];
    const session = SESSIONS[role];
    if (title === undefined || session === undefined) {
      throw new Error(`題・「role 要求」・起きたことの順に書く: ${scene}`);
    }
    it(
      title,
      seeded,
      async (world) => {
        for (const statement of setup) {
          await world.runSql(statement);
        }
        expect(await world.outcomeOf(session, request)).toBe(
          outcome.join("\n"),
        );
      },
      overrides,
    );
  }
};
