import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Effect, HashMap, Option, Result } from "effect";
import { AsyncData } from "foldkit";
import {
  all,
  Command,
  change,
  click,
  expect as expectInScene,
  given,
  label,
  nth,
  role,
  scene,
  submit,
  withViewInputs,
} from "foldkit/scene";
import { fromString } from "foldkit/url";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { SkillId, TeamId } from "../../../../db/ids";
import type { SpaHttpClient } from "../../shared/spa-http-client";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..");
const SLOW_TEST_TIMEOUT = 300_000;

const run = (
  cwd: string,
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
) => {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", env });
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
  };
};

const temporaryDirs: string[] = [];
afterAll(() => {
  for (const dir of temporaryDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const temporaryDir = (name: string) => {
  const dir = mkdtempSync(path.join(tmpdir(), `taimei-722-${name}-`));
  temporaryDirs.push(dir);
  return dir;
};

const SKIPPED_IN_COPY = new Set(["node_modules"]);
const SKIPPED_IN_DIR_COPY = new Set(["dist", "tsconfig.tsbuildinfo"]);
const ACCEPTANCE_DIRS = [
  "web/src/__tests__/acceptance",
  "src/__tests__/acceptance",
];

const copyRepoEntry = (
  copy: string,
  entry: string,
  copiedDirs: ReadonlySet<string>,
) => {
  const source = path.join(REPO_ROOT, entry);
  const target = path.join(copy, entry);
  if (copiedDirs.has(entry)) {
    cpSync(source, target, {
      recursive: true,
      filter: (file) => !SKIPPED_IN_DIR_COPY.has(path.basename(file)),
    });
  } else if (statSync(source).isFile()) {
    copyFileSync(source, target);
  } else {
    symlinkSync(source, target);
  }
};

const linkNodeModules = (copy: string) => {
  mkdirSync(path.join(copy, "node_modules"));
  for (const entry of readdirSync(path.join(REPO_ROOT, "node_modules"))) {
    if (entry !== ".cache") {
      symlinkSync(
        path.join(REPO_ROOT, "node_modules", entry),
        path.join(copy, "node_modules", entry),
      );
    }
  }
};

const repoCopy = (name: string, copiedDirs: ReadonlySet<string>) => {
  const copy = temporaryDir(name);
  for (const entry of readdirSync(REPO_ROOT)) {
    if (!SKIPPED_IN_COPY.has(entry)) {
      copyRepoEntry(copy, entry, copiedDirs);
    }
  }
  for (const dir of ACCEPTANCE_DIRS.filter((dir) =>
    copiedDirs.has(dir.split("/")[0] ?? ""),
  )) {
    rmSync(path.join(copy, dir), { recursive: true, force: true });
  }
  linkNodeModules(copy);
  return copy;
};

const PROBES = {
  customDomainWithSecretsStore: {
    file: "infra/__tests__/custom-domain-with-secrets-store.probe.ts",
    source: `import { STAGES, type StageConfig } from "../stages";

export const stage: StageConfig = {
  ...STAGES.production,
  secrets: { ...STAGES.production.secrets, type: "secrets_store_secret" },
};
`,
  },
  customDomainWithNonProductionEntry: {
    file: "infra/__tests__/custom-domain-with-non-production-entry.probe.ts",
    source: `import { STAGES, type StageConfig } from "../stages";

export const stage: StageConfig = {
  ...STAGES.production,
  entry: "testing/staging-worker.ts",
};
`,
  },
  behindAccessWithWorkerSecret: {
    file: "infra/__tests__/behind-access-with-worker-secret.probe.ts",
    source: `import { STAGES, type StageConfig } from "../stages";

export const stage: StageConfig = {
  ...STAGES.staging,
  secrets: { ...STAGES.staging.secrets, type: "secret_text" },
};
`,
  },
  behindAccessWithProductionEntry: {
    file: "infra/__tests__/behind-access-with-production-entry.probe.ts",
    source: `import { STAGES, type StageConfig } from "../stages";

export const stage: StageConfig = {
  ...STAGES.staging,
  entry: "src/worker.ts",
};
`,
  },
  levelOfAnyCell: {
    file: "web/src/dashboard/__tests__/level-of-any-cell.probe.ts",
    source: `import type { Cell } from "../skill-matrix";

export const levelOf = (cell: Cell) => cell.level;
`,
  },
  wantsToLearnOfAnyCell: {
    file: "web/src/dashboard/__tests__/wants-to-learn-of-any-cell.probe.ts",
    source: `import type { Cell } from "../skill-matrix";

export const wantsToLearnOf = (cell: Cell) => cell.wantsToLearn;
`,
  },
  dbServiceOutsideScope: {
    file: "src/services/__tests__/db-service-outside-scope.probe.ts",
    source: `import { Effect } from "effect";
import { db } from "@/db/drizzle/client";
import { Db } from "../db-service";

export const provided = Effect.void.pipe(Effect.provideService(Db, db));
`,
  },
  findTeamOutsideScope: {
    file: "src/services/__tests__/find-team-outside-scope.probe.ts",
    source: `import { db } from "@/db/drizzle/client";
import { findTeam } from "../team-queries";

export const found = findTeam(db, "00000000-0000-4000-8000-0000000000aa");
`,
  },
  selfScopingOutsideScope: {
    file: "src/services/__tests__/self-scoping-outside-scope.probe.ts",
    source: `import { Effect, Result } from "effect";
import { db } from "@/db/drizzle/client";
import { purgeDeparted } from "@/src/lib/purge-departed";
import { writeInCompanyScope } from "../company-scope";
import { ReadDb } from "../db-service";

export const read = Effect.void.pipe(Effect.provideService(ReadDb, db));

export const written = (
  companyId: Parameters<typeof writeInCompanyScope>[1],
) => writeInCompanyScope(db, companyId, async () => Result.succeed(1));

export const purged = (
  rest: Omit<Parameters<typeof purgeDeparted>[0], "db">,
) => purgeDeparted({ ...rest, db });
`,
  },
} as const;

type Probe = keyof typeof PROBES;

const typecheckOfProbes = new Map<string, Promise<string>>();

const typecheckOutputWithProbes = (probe: Probe) => {
  const project = PROBES[probe].file.startsWith("web/") ? "web" : "root";
  const running =
    typecheckOfProbes.get(project) ??
    new Promise<string>((resolve) => {
      const copy = repoCopy(
        `typecheck-${project}`,
        new Set(["web", "src", "db", "infra"]),
      );
      for (const { file, source } of Object.values(PROBES)) {
        if (file.startsWith("web/") === (project === "web")) {
          writeFileSync(path.join(copy, file), source);
        }
      }
      const child = spawn("bun", ["run", "typecheck"], { cwd: copy });
      let output = "";
      child.stdout.on("data", (chunk) => {
        output += chunk;
      });
      child.stderr.on("data", (chunk) => {
        output += chunk;
      });
      child.on("close", () => resolve(output));
    });
  typecheckOfProbes.set(project, running);
  return running;
};

const typeErrorsIn = async (probe: Probe) =>
  (await typecheckOutputWithProbes(probe))
    .split("\n")
    .filter(
      (line) =>
        line.includes(path.basename(PROBES[probe].file)) &&
        line.includes("error TS"),
    ).length;

const ORIGIN = "https://app.example.com";
const TEAM_ID = TeamId.make("00000000-0000-4000-8000-0000000000aa");
const MY_USER_ID = "u_1";
const DESIGN = {
  id: SkillId.make("00000000-0000-4000-8000-000000000a01"),
  name: "設計",
};
const BUILD = {
  id: SkillId.make("00000000-0000-4000-8000-000000000a02"),
  name: "実装",
};
const TESTING = {
  id: SkillId.make("00000000-0000-4000-8000-000000000a03"),
  name: "テスト",
};

const TEAMS_ROUTE = "/dashboard/teams";
const TEAM_ROUTE = `/dashboard/teams/${TEAM_ID}`;
const MEMBERS_ROUTE = "/dashboard/members";

const urlOf = (pathname: string) =>
  Option.getOrThrow(fromString(`${ORIGIN}${pathname}`));

const teamsNamed = (name: string) => ({ teams: [{ id: TEAM_ID, name }] });
const teamPageWithMyLevel = (level: 0 | 1 | 2 | 3) => ({
  team: {
    id: TEAM_ID,
    name: "開発",
    skills: [DESIGN],
    assignedUserIds: [MY_USER_ID],
    levels: [
      { userId: MY_USER_ID, skillId: DESIGN.id, level, wantsToLearn: false },
    ],
  },
  members: [{ userId: MY_USER_ID, name: "山田 花子" }],
});

type Issued = Readonly<{ name: string; args?: Readonly<{ request?: number }> }>;

const dashboard = async (pathname: string) => {
  const application = await import("../../app/dashboard/main");
  const changes = await import("../../dashboard/changed-by-mutation");
  const { DashboardRoute } = await import("../../app/dashboard/route");
  let model: import("../../app/dashboard/main").Model;
  const issued: Issued[] = [];
  const apply = (step: {
    readonly model: typeof model;
    readonly commands?: ReadonlyArray<Issued>;
  }) => {
    model = step.model;
    issued.push(...(step.commands ?? []));
  };
  apply(application.init(urlOf(pathname)));
  const lastRequestOf = (name: string) => {
    const request = issued.findLast((command) => command.name === name)?.args
      ?.request;
    if (request === undefined) {
      throw new Error(`${name} を送っていない`);
    }
    return request;
  };
  const send = (message: import("../../app/dashboard/main").Message) =>
    apply(application.update(model, message));
  return {
    enter: (next: string) =>
      send(application.Message.ChangedUrl({ url: urlOf(next) })),
    hoverTeams: () =>
      send(application.Message.HoveredLink({ route: DashboardRoute.Teams() })),
    hoverTeam: () =>
      send(
        application.Message.HoveredLink({
          route: DashboardRoute.Team({ teamId: TEAM_ID }),
        }),
      ),
    teamsSettle: (
      result: Result.Result<ReturnType<typeof teamsNamed>, string>,
      request = lastRequestOf("LoadTeams"),
    ) => send(application.Message.SettledLoadTeams({ request, result })),
    teamSettle: (
      result: Result.Result<ReturnType<typeof teamPageWithMyLevel>, string>,
      request = lastRequestOf("LoadTeam"),
    ) =>
      send(
        application.Message.SettledLoadTeam({
          teamId: TEAM_ID,
          request,
          result,
        }),
      ),
    meSettle: () =>
      send(
        application.Message.SettledLoadMe({
          request: lastRequestOf("LoadMe"),
          result: Result.succeed({
            userId: MY_USER_ID,
            name: "山田 花子",
            canManage: true,
          }),
        }),
      ),
    outdateTeams: () =>
      apply(
        application.reflectChange(
          changes.ChangedByMutation.TeamCreated({ teamId: TEAM_ID }),
        )(model),
      ),
    saveMyLevel: (level: 0 | 1 | 2 | 3) =>
      apply(
        application.reflectChange(
          changes.ChangedByMutation.MyLevels({
            teamId: TEAM_ID,
            myUserId: MY_USER_ID,
            entries: [{ skillId: DESIGN.id, level, wantsToLearn: false }],
          }),
        )(model),
      ),
    lastRequestOf,
    loadsOf: (name: string) =>
      issued.filter((command) => command.name === name).length,
    teams: () => model.teams.data,
    team: () =>
      Option.match(HashMap.get(model.teamById, TEAM_ID), {
        onNone: () => AsyncData.Idle(),
        onSome: (cached) => cached.data,
      }),
  };
};

const valueOf = <Value, Failure>(data: AsyncData.AsyncData<Value, Failure>) =>
  Option.getOrUndefined(AsyncData.getData(data));

const errorOf = <Value, Failure>(data: AsyncData.AsyncData<Value, Failure>) =>
  Option.getOrUndefined(AsyncData.getError(data));

describe("#722 12-1 dashboard の cache の振る舞い", () => {
  it("値の無いチームの一覧の route に入ると、応答が届くまで一覧の値を持たず、届くとその値を持つ", async () => {
    const opened = await dashboard(TEAMS_ROUTE);

    expect(opened.loadsOf("LoadTeams")).toBe(1);
    expect(valueOf(opened.teams())).toBeUndefined();
    opened.teamsSettle(Result.succeed(teamsNamed("開発")));
    expect(valueOf(opened.teams())).toEqual(teamsNamed("開発"));
  });

  it("値の在る一覧の route に入り直すと、前の値を持ったまま取得を 1 つ送り、応答が届くと新しい値を持つ", async () => {
    const opened = await dashboard(TEAMS_ROUTE);
    opened.teamsSettle(Result.succeed(teamsNamed("前の一覧")));
    opened.enter(MEMBERS_ROUTE);
    opened.enter(TEAMS_ROUTE);

    expect(opened.loadsOf("LoadTeams")).toBe(2);
    expect(valueOf(opened.teams())).toEqual(teamsNamed("前の一覧"));
    opened.teamsSettle(Result.succeed(teamsNamed("新しい一覧")));
    expect(valueOf(opened.teams())).toEqual(teamsNamed("新しい一覧"));
  });

  it("前の値を持ったままの取得が失敗すると、前の値と失敗の文言を持つ", async () => {
    const opened = await dashboard(TEAMS_ROUTE);
    opened.teamsSettle(Result.succeed(teamsNamed("前の一覧")));
    opened.enter(MEMBERS_ROUTE);
    opened.enter(TEAMS_ROUTE);
    opened.teamsSettle(Result.fail("チームを取得できませんでした"));

    expect({
      value: valueOf(opened.teams()),
      error: errorOf(opened.teams()),
    }).toEqual({
      value: teamsNamed("前の一覧"),
      error: "チームを取得できませんでした",
    });
  });

  it("値の無いチームの link に hover すると取得を 1 つ送り、応答の後に入っても取得を送らず、もう 1 度入ると送る", async () => {
    const opened = await dashboard(TEAMS_ROUTE);
    opened.hoverTeam();
    expect(opened.loadsOf("LoadTeam")).toBe(1);
    opened.teamSettle(Result.succeed(teamPageWithMyLevel(1)));

    opened.enter(TEAM_ROUTE);
    expect(opened.loadsOf("LoadTeam")).toBe(1);
    expect(valueOf(opened.team())).toEqual(teamPageWithMyLevel(1));

    opened.enter(TEAMS_ROUTE);
    opened.enter(TEAM_ROUTE);
    expect(opened.loadsOf("LoadTeam")).toBe(2);
  });

  it("先読みの応答の前にその route に入ると、取得を増やさず、応答が届くとその値を持つ", async () => {
    const opened = await dashboard(TEAMS_ROUTE);
    opened.hoverTeam();
    opened.enter(TEAM_ROUTE);

    expect(opened.loadsOf("LoadTeam")).toBe(1);
    opened.teamSettle(Result.succeed(teamPageWithMyLevel(2)));
    expect(valueOf(opened.team())).toEqual(teamPageWithMyLevel(2));
  });

  it("値の在る一覧の link に hover しても取得を送らない", async () => {
    const opened = await dashboard(TEAMS_ROUTE);
    opened.teamsSettle(Result.succeed(teamsNamed("開発")));
    opened.enter(MEMBERS_ROUTE);
    opened.hoverTeams();

    expect(opened.loadsOf("LoadTeams")).toBe(1);
  });

  it("先読みが失敗したチームの route に入ると、取得を 1 つ送る", async () => {
    const opened = await dashboard(TEAMS_ROUTE);
    opened.hoverTeam();
    opened.teamSettle(Result.fail("チームを取得できませんでした"));
    opened.enter(TEAM_ROUTE);

    expect(opened.loadsOf("LoadTeam")).toBe(2);
    expect(errorOf(opened.team())).toBeUndefined();
  });

  it("更新で一覧を古くした後に一覧の route に入ると、前の値を持たずに取得を待つ", async () => {
    const opened = await dashboard(TEAMS_ROUTE);
    opened.teamsSettle(Result.succeed(teamsNamed("前の一覧")));
    opened.enter(MEMBERS_ROUTE);
    opened.outdateTeams();
    opened.enter(TEAMS_ROUTE);

    expect(opened.loadsOf("LoadTeams")).toBe(2);
    expect(AsyncData.isLoading(opened.teams())).toBe(true);
  });

  it("取得の途中で一覧を古くし、その応答が届いた後に入ると、前の値を持たずに取得を待つ", async () => {
    const opened = await dashboard(TEAMS_ROUTE);
    opened.enter(MEMBERS_ROUTE);
    opened.outdateTeams();
    opened.teamsSettle(Result.succeed(teamsNamed("古くした一覧")));
    opened.enter(TEAMS_ROUTE);

    expect(opened.loadsOf("LoadTeams")).toBe(2);
    expect(AsyncData.isLoading(opened.teams())).toBe(true);
  });

  it("後から始めた取得の前に送った取得の応答は捨て、後から始めた取得の値を持つ", async () => {
    const opened = await dashboard(TEAMS_ROUTE);
    const first = opened.lastRequestOf("LoadTeams");
    opened.enter(MEMBERS_ROUTE);
    opened.outdateTeams();
    opened.enter(TEAMS_ROUTE);
    const second = opened.lastRequestOf("LoadTeams");

    opened.teamsSettle(Result.succeed(teamsNamed("新しい一覧")), second);
    opened.teamsSettle(Result.succeed(teamsNamed("古い一覧")), first);
    expect(valueOf(opened.teams())).toEqual(teamsNamed("新しい一覧"));
  });

  it("チームの取得の途中でなければ、自分のレベルの保存の成功は取得を送らずに保存した値を持つ", async () => {
    const opened = await dashboard(TEAM_ROUTE);
    opened.teamSettle(Result.succeed(teamPageWithMyLevel(1)));
    opened.saveMyLevel(3);

    expect(opened.loadsOf("LoadTeam")).toBe(1);
    expect(valueOf(opened.team())).toEqual(teamPageWithMyLevel(3));
  });

  it("チームの取得の途中なら、自分のレベルの保存の成功は取得をもう 1 つ送る", async () => {
    const opened = await dashboard(TEAM_ROUTE);
    opened.teamSettle(Result.succeed(teamPageWithMyLevel(1)));
    opened.enter(TEAMS_ROUTE);
    opened.enter(TEAM_ROUTE);
    opened.saveMyLevel(3);

    expect(opened.loadsOf("LoadTeam")).toBe(3);
    expect(valueOf(opened.team())).toEqual(teamPageWithMyLevel(3));
  });
});

describe("#722 12-3 stage の表の、一緒に動く値", () => {
  it(
    "custom domain で出す stage の値に Secrets Store の secret を書くと、bun run typecheck が落ちる",
    async () => {
      expect(
        await typeErrorsIn("customDomainWithSecretsStore"),
      ).toBeGreaterThan(0);
    },
    SLOW_TEST_TIMEOUT,
  );

  it(
    "custom domain で出す stage の値に本番以外の入口 (testing/staging-worker.ts) を書くと、bun run typecheck が落ちる",
    async () => {
      expect(
        await typeErrorsIn("customDomainWithNonProductionEntry"),
      ).toBeGreaterThan(0);
    },
    SLOW_TEST_TIMEOUT,
  );

  it(
    "Access の後ろで出す stage の値に Worker の secret (secret_text) を書くと、bun run typecheck が落ちる",
    async () => {
      expect(
        await typeErrorsIn("behindAccessWithWorkerSecret"),
      ).toBeGreaterThan(0);
    },
    SLOW_TEST_TIMEOUT,
  );

  it(
    "Access の後ろで出す stage の値に本番の入口 (src/worker.ts) を書くと、bun run typecheck が落ちる",
    async () => {
      expect(
        await typeErrorsIn("behindAccessWithProductionEntry"),
      ).toBeGreaterThan(0);
    },
    SLOW_TEST_TIMEOUT,
  );
});

const LEVELS = [
  {
    userId: MY_USER_ID,
    skillId: DESIGN.id,
    level: 2 as const,
    wantsToLearn: false,
  },
  { userId: "u_3", skillId: DESIGN.id, level: 3 as const, wantsToLearn: true },
];

const TEAM = {
  id: TEAM_ID,
  name: "開発",
  skills: [DESIGN, BUILD, TESTING],
  assignedUserIds: [MY_USER_ID, "u_3"],
  levels: LEVELS,
};

const MEMBERS = [
  { userId: MY_USER_ID, name: "山田 花子" },
  { userId: "u_3", name: "鈴木 一郎" },
];

const SENT = [
  { skillId: DESIGN.id, level: 3 as const, wantsToLearn: false },
  { skillId: BUILD.id, level: 0 as const, wantsToLearn: true },
];

const teamPage = async () => {
  const page = await import("../../dashboard/pages/Team");
  const Mutation = await import("../../dashboard/mutation");
  const MyLevelsForm = await import("../../dashboard/my-levels-form");
  const changes = await import("../../dashboard/changed-by-mutation");
  const viewWith = withViewInputs(page.view, {
    teamId: TEAM_ID,
    myUserId: MY_USER_ID,
    canManage: true,
    team: AsyncData.Success({ data: { team: TEAM, members: MEMBERS } }),
    teamsHref: "/dashboard/teams",
  });
  const fromMyLevelsForm = (
    message: import("../../dashboard/my-levels-form").Message,
  ) => page.Message.GotMyLevelsFormMessage({ message });
  const submitted = page.update(
    page.init(),
    fromMyLevelsForm(
      MyLevelsForm.Message.SubmittedMyLevelsForm({
        teamId: TEAM_ID,
        myUserId: MY_USER_ID,
        entries: SENT,
      }),
    ),
  ).model;
  const settled = (message: import("../../dashboard/mutation").Message) =>
    page.update(
      submitted,
      fromMyLevelsForm(MyLevelsForm.Message.GotMutationMessage({ message })),
    ).model;
  return { page, Mutation, changes, viewWith, submitted, settled };
};

const holdsSent = (value: unknown, seen = new Set<unknown>()): boolean => {
  if (value === null || typeof value !== "object" || seen.has(value)) {
    return false;
  }
  seen.add(value);
  if (
    SENT.some(
      (entry) =>
        JSON.stringify(entry) ===
        JSON.stringify(
          Object.fromEntries(
            Object.keys(entry).map((key) => [
              key,
              (value as Record<string, unknown>)[key],
            ]),
          ),
        ),
    )
  ) {
    return true;
  }
  const children =
    Symbol.iterator in value && !Array.isArray(value)
      ? [...(value as Iterable<unknown>)]
      : Object.values(value);
  return children.some((child) => holdsSent(child, seen));
};

const myRow = nth(all.selector("tbody tr"), 0);

describe("#722 12-4 送信中だけ意味のある値", () => {
  it("自分のレベルの保存が成功した後、チームの page の Model は送った値を持たない", async () => {
    const { Mutation, changes, submitted, settled } = await teamPage();
    expect(holdsSent(submitted)).toBe(true);

    const succeeded = settled(
      Mutation.Message.SucceededMutation({
        changed: changes.ChangedByMutation.MyLevels({
          teamId: TEAM_ID,
          myUserId: MY_USER_ID,
          entries: SENT,
        }),
      }),
    );

    expect(holdsSent(succeeded)).toBe(false);
  });

  it("自分のレベルの保存が失敗した後、チームの page の Model は送った値を持たない", async () => {
    const { Mutation, settled } = await teamPage();

    const failed = settled(
      Mutation.Message.FailedMutation({ message: "保存できませんでした" }),
    );

    expect(holdsSent(failed)).toBe(false);
  });

  it("保存の応答を待つ間は星取表の自分の行に送った値を描き、失敗すると保存した値に戻す", async () => {
    const { page, Mutation, viewWith, submitted, settled } = await teamPage();
    const failed = settled(
      Mutation.Message.FailedMutation({ message: "保存できませんでした" }),
    );

    scene(
      { update: page.update, view: viewWith() },
      given(submitted),
      expectInScene(myRow).toContainText("◎"),
      expectInScene(myRow).toContainText("学"),
    );
    scene(
      { update: page.update, view: viewWith() },
      given(failed),
      expectInScene(myRow).toContainText("○"),
      expectInScene(myRow).not.toContainText("◎"),
    );
  });
});

const REJECTION = "スキルを削除できなかった前回の文言";
const REMOVE_DESIGN = {
  teamId: TEAM_ID,
  skillId: DESIGN.id,
  confirmation: "「設計」を削除します",
};

type TeamPageModule = typeof import("../../dashboard/pages/Team");
type TeamPageModel = import("../../dashboard/pages/Team").Model;
type TeamPageMessage = import("../../dashboard/pages/Team").Message;

const answeredWithoutConfirming = async (
  page: TeamPageModule,
  model: TeamPageModel,
  clicked: TeamPageMessage,
) => {
  const step = page.update(model, clicked);
  const [command] = step.commands ?? [];
  if (command === undefined) {
    throw new Error("確認の付いた更新の Command が出ていない");
  }
  vi.stubGlobal("window", { confirm: () => false });
  const { SpaHttpClient } = await import("../../shared/spa-http-client");
  const answered = await Effect.runPromise(
    command.effect.pipe(
      Effect.provideService(SpaHttpClient, {} as SpaHttpClient["Service"]),
    ) as Effect.Effect<TeamPageMessage>,
  );
  return {
    command,
    answered,
    canceled: page.update(step.model, answered).model,
  };
};

const removalAfterRejection = async () => {
  const { page, Mutation, viewWith } = await teamPage();
  const submitted = page.update(
    page.init(),
    page.Message.ClickedRemoveSkill(REMOVE_DESIGN),
  ).model;
  const rejected = page.update(
    submitted,
    page.Message.GotMutationMessage({
      slotId: "removingSkill",
      message: Mutation.Message.FailedMutation({ message: REJECTION }),
    }),
  ).model;
  return {
    page,
    viewWith,
    ...(await answeredWithoutConfirming(
      page,
      rejected,
      page.Message.ClickedRemoveSkill(REMOVE_DESIGN),
    )),
  };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("#722 12-4 確認の付いた更新の取り消し", () => {
  it("失敗の文言が出ているスキルの削除を押すと、出る Command の引数は失敗の文言を持たない", async () => {
    const { command } = await removalAfterRejection();

    expect(JSON.stringify(command.args ?? {})).not.toContain(REJECTION);
  });

  it("確認を取り消した時の Message は失敗の文言を持たず、受けると送信の前の失敗の文言に戻る", async () => {
    const { page, viewWith, answered, canceled } =
      await removalAfterRejection();

    expect(JSON.stringify(answered)).not.toContain(REJECTION);
    scene(
      { update: page.update, view: viewWith() },
      given(canceled),
      expectInScene(role("alert")).toHaveText(REJECTION),
    );
  });

  it.each([
    [
      "スキルの削除",
      `${DESIGN.name} を削除`,
      (page: TeamPageModule) => page.Message.ClickedRemoveSkill(REMOVE_DESIGN),
    ],
    [
      "外す",
      `${MEMBERS[1]?.name} を外す`,
      (page: TeamPageModule) =>
        page.Message.ClickedUnassign({
          teamId: TEAM_ID,
          userId: "u_3",
          confirmation: "外します",
        }),
    ],
    [
      "チームの削除",
      "チームを削除",
      (page: TeamPageModule) =>
        page.Message.ClickedDeleteTeam({
          teamId: TEAM_ID,
          confirmation: "削除します",
        }),
    ],
  ])(
    "未送信の%sの確認を取り消すと、未送信に戻り、button は押せる",
    async (_, buttonName, clickedOf) => {
      const { page, viewWith } = await teamPage();
      const { canceled } = await answeredWithoutConfirming(
        page,
        page.init(),
        clickedOf(page),
      );

      scene(
        { update: page.update, view: viewWith() },
        given(canceled),
        expectInScene(role("button", { name: buttonName })).not.toBeDisabled(),
        expectInScene(role("alert")).not.toExist(),
      );
    },
  );
});

describe("#722 12-6 星取表の升の未記入", () => {
  it(
    "星取表の升を受け取り、未記入かを見ずにレベルを読む code を書くと、bun run typecheck が落ちる",
    async () => {
      expect(await typeErrorsIn("levelOfAnyCell")).toBeGreaterThan(0);
    },
    SLOW_TEST_TIMEOUT,
  );

  it(
    "星取表の升を受け取り、未記入かを見ずに学びたいを読む code を書くと、bun run typecheck が落ちる",
    async () => {
      expect(await typeErrorsIn("wantsToLearnOfAnyCell")).toBeGreaterThan(0);
    },
    SLOW_TEST_TIMEOUT,
  );

  it("星取表は未記入の升に「—」と「未記入」、記入済みの升に記号とレベルの名前と学びたいを描き、偏りと学びたいの数は記入済みの升だけを数える", async () => {
    const { page, viewWith } = await teamPage();

    scene(
      { update: page.update, view: viewWith() },
      given(page.init()),
      expectInScene(myRow).toHaveText("山田 花子○一人でできる—未記入—未記入"),
      expectInScene(nth(all.selector("tbody tr"), 1)).toHaveText(
        "鈴木 一郎◎学教えられる、学びたい—未記入—未記入",
      ),
      expectInScene(nth(all.selector("tfoot td"), 0)).toHaveText(""),
      expectInScene(nth(all.selector("tfoot td"), 1)).toHaveText("偏り"),
      expectInScene(nth(all.selector("tfoot td"), 2)).toHaveText("偏り"),
      expectInScene(nth(all.selector("tfoot td"), 3)).toHaveText("1"),
      expectInScene(nth(all.selector("tfoot td"), 4)).toHaveText("0"),
      expectInScene(nth(all.selector("tfoot td"), 5)).toHaveText("0"),
    );
  });

  it("未記入のスキルの select は「—: 未記入」を選び、未記入のまま学びたいだけを付けて保存すると、未経験と学びたいを送り、未記入のままのスキルは送らない", async () => {
    const { page, Mutation, viewWith } = await teamPage();

    scene(
      { update: page.update, view: viewWith({ canManage: false }) },
      given(page.init()),
      expectInScene(label(`${BUILD.name} のレベル`)).toHaveValue(""),
      expectInScene(
        nth(
          all.selector(`select[aria-label="${BUILD.name} のレベル"] option`),
          0,
        ),
      ).toHaveText("—: 未記入"),
      expectInScene(label(`${TESTING.name} のレベル`)).toHaveValue(""),
      change(label(`${DESIGN.name} のレベル`), "3"),
      click(label(`${BUILD.name} を学びたい`)),
      submit(role("form")),
      Command.expectHas(
        Mutation.SaveMyLevels({
          teamId: TEAM_ID,
          myUserId: MY_USER_ID,
          entries: SENT,
        }),
      ),
      Command.resolve(
        Mutation.SaveMyLevels,
        Mutation.Message.FailedMutation({ message: "保存できませんでした" }),
      ),
    );
  });
});

describe("#722 12-6 GLOSSARY の未記入", () => {
  it("GLOSSARY.md が「未記入」の項を持ち、その項が「未経験」に触れる", () => {
    const glossary = readFileSync(path.join(REPO_ROOT, "GLOSSARY.md"), "utf8");
    const entry = glossary
      .split("\n\n")
      .find((block) => block.startsWith("**未記入**"));

    expect(entry).toBeDefined();
    expect(entry).toContain("未経験");
  });
});

describe("#722 12-7 事業所の scope が付いた接続", () => {
  it(
    "Db の Service に scope の外の接続 (db/drizzle/client.ts の db) を渡すと、bun run typecheck が落ちる",
    async () => {
      expect(await typeErrorsIn("dbServiceOutsideScope")).toBeGreaterThan(0);
    },
    SLOW_TEST_TIMEOUT,
  );

  it(
    "チームを読む関数 (findTeam) に scope の外の接続を渡すと、bun run typecheck が落ちる",
    async () => {
      expect(await typeErrorsIn("findTeamOutsideScope")).toBeGreaterThan(0);
    },
    SLOW_TEST_TIMEOUT,
  );

  it(
    "ReadDb の Service と purgeDeparted と writeInCompanyScope に scope の外の接続 (db) を渡す code は、bun run typecheck を通る",
    async () => {
      expect(await typeErrorsIn("selfScopingOutsideScope")).toBe(0);
    },
    SLOW_TEST_TIMEOUT,
  );
});

const DEPLOY_WORKFLOW = ".github/workflows/deploy.yml";
const INFRA_TEST = "infra/__tests__/deploy-workflow.test.ts";

const infraTestsWithDeployEdit = (
  edit: (workflow: string) => string,
): { status: number | null; output: string } => {
  const copy = repoCopy("deploy", new Set([".github", "infra"]));
  const workflowPath = path.join(copy, DEPLOY_WORKFLOW);
  const before = readFileSync(workflowPath, "utf8");
  const after = edit(before);
  if (after === before) {
    throw new Error("deploy.yml を書き換えられなかった");
  }
  writeFileSync(workflowPath, after);
  writeFileSync(
    path.join(copy, "vitest.deploy.config.ts"),
    `import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: [{ find: "@", replacement: resolve(import.meta.dirname, "./") }] },
  test: { environment: "node", include: ["infra/__tests__/**/*.test.ts"] },
});
`,
  );
  return run(copy, "bunx", [
    "vitest",
    "run",
    "--config",
    "vitest.deploy.config.ts",
    INFRA_TEST,
  ]);
};

const stepBlocks = (workflow: string) => workflow.split(/(?=\n {6}- name: )/);

const moveStepBefore = (workflow: string, moved: string, before: string) => {
  const blocks = stepBlocks(workflow);
  const movedIndex = blocks.findIndex((block) => block.includes(moved));
  const movedBlock = blocks[movedIndex];
  if (movedBlock === undefined) {
    throw new Error(`${moved} の step が無い`);
  }
  const rest = blocks.filter((_, index) => index !== movedIndex);
  const beforeIndex = rest.findIndex((block) => block.includes(before));
  if (beforeIndex < 0) {
    throw new Error(`${before} の step が無い`);
  }
  return [
    ...rest.slice(0, beforeIndex),
    movedBlock,
    ...rest.slice(beforeIndex),
  ].join("");
};

const STAGING_MARK_CHECK = "run: bun testing/check-staging-database.ts";
const STAGING_DEPLOY = "--stage staging";
const STAGING_SMOKE = "scripts/staging-smoke.sh";
const PRODUCTION_DEPLOY = "--stage production";
const MIGRATE = "run: bunx drizzle-kit migrate";

const stagingJobOf = (workflow: string) =>
  workflow.slice(0, workflow.indexOf("\n  Deploy:\n"));
const productionJobOf = (workflow: string) =>
  workflow.slice(workflow.indexOf("\n  Deploy:\n"));

describe("#722 12-8 deploy の順序", () => {
  it.each([
    [
      "staging の job で migrate の step を印の確認の step より前に置く",
      (workflow: string) =>
        moveStepBefore(stagingJobOf(workflow), MIGRATE, STAGING_MARK_CHECK) +
        productionJobOf(workflow),
    ],
    [
      "staging の job で deploy の step を migrate の step より前に置く",
      (workflow: string) =>
        moveStepBefore(stagingJobOf(workflow), STAGING_DEPLOY, MIGRATE) +
        productionJobOf(workflow),
    ],
    [
      "staging の job で smoke の step を deploy の step より前に置く",
      (workflow: string) =>
        moveStepBefore(stagingJobOf(workflow), STAGING_SMOKE, STAGING_DEPLOY) +
        productionJobOf(workflow),
    ],
    [
      "本番の job の needs: staging を消す",
      (workflow: string) => workflow.replace("    needs: staging\n", ""),
    ],
    [
      "本番の job で deploy の step を migrate の step より前に置く",
      (workflow: string) =>
        stagingJobOf(workflow) +
        moveStepBefore(productionJobOf(workflow), PRODUCTION_DEPLOY, MIGRATE),
    ],
    [
      "staging の job の deploy の --stage を production にする",
      (workflow: string) => workflow.replace(STAGING_DEPLOY, PRODUCTION_DEPLOY),
    ],
  ])(
    "%sと、infra の試験が落ちる",
    (_edit, edit) => {
      expect(infraTestsWithDeployEdit(edit).status).not.toBe(0);
    },
    SLOW_TEST_TIMEOUT,
  );

  it(
    "今の deploy.yml では、infra の試験が通る",
    () => {
      const result = infraTestsWithDeployEdit((workflow) => `${workflow}\n`);

      expect({ status: result.status, output: result.output }).toMatchObject({
        status: 0,
      });
    },
    SLOW_TEST_TIMEOUT,
  );
});

const QA_SERVE = path.join(REPO_ROOT, "scripts/qa-serve.sh");

const STUB_DOCKER = `#!/usr/bin/env bash
state="$QA_STUB_STATE"
echo "$1 \${*: -1}" >>"$state/calls"
if [ "$1" = run ]; then
  shift
  while [ $# -gt 0 ]; do
    if [ "$1" = --name ]; then echo "$2" >>"$state/containers"; shift; fi
    shift
  done
  exit 0
fi
if [ "$1" = rm ] || [ "$1" = stop ]; then
  touch "$state/containers"
  for name in "$@"; do
    grep -vx -- "$name" "$state/containers" >"$state/containers.next" || true
    mv "$state/containers.next" "$state/containers"
  done
  exit 0
fi
if [ "$1" = compose ]; then
  cat >/dev/null
  case " $* " in
  *" up "*) echo up >"$state/compose" ;;
  *" down "*) rm -f "$state/compose" ;;
  esac
  exit 0
fi
exit 0
`;

const STUB_FAILING_MIGRATE = `#!/usr/bin/env bash
[ "$1 $2" = "drizzle-kit migrate" ] && exit 1
exit 0
`;

const STUB_NOTHING_LISTENING = `#!/usr/bin/env bash
if [ -n "$QA_STUB_LISTENER" ] && [ "$*" != "\${*/3000/}" ]; then
  echo "$QA_STUB_LISTENER"
  exit 0
fi
exit 1
`;

const STUB_SUCCESS = `#!/usr/bin/env bash
exit 0
`;

const qaServeStubs = () => {
  const dir = temporaryDir("qa-serve");
  const bin = path.join(dir, "bin");
  const state = path.join(dir, "state");
  const tmp = path.join(dir, "tmp");
  for (const created of [bin, state, tmp]) {
    mkdirSync(created);
  }
  const stubs: Record<string, string> = {
    docker: STUB_DOCKER,
    bunx: STUB_FAILING_MIGRATE,
    lsof: STUB_NOTHING_LISTENING,
    curl: STUB_SUCCESS,
    bun: STUB_SUCCESS,
    pkill: STUB_SUCCESS,
    nohup: STUB_SUCCESS,
  };
  for (const [name, source] of Object.entries(stubs)) {
    writeFileSync(path.join(bin, name), source);
    chmodSync(path.join(bin, name), 0o755);
  }
  const env = (extra: NodeJS.ProcessEnv = {}) => ({
    ...process.env,
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    TMPDIR: tmp,
    QA_STUB_STATE: state,
    ...extra,
  });
  const linesOf = (file: string) =>
    existsSync(path.join(state, file))
      ? readFileSync(path.join(state, file), "utf8")
          .split("\n")
          .filter((line) => line !== "")
      : [];
  return { env, linesOf, state };
};

const isRunning = (pid: number) => {
  const { output } = run(REPO_ROOT, "ps", ["-o", "stat=", "-p", String(pid)]);
  return output.trim() !== "" && !output.trim().startsWith("Z");
};

describe("#722 12-9 qa-serve の起動と停止", () => {
  it(
    "serve の migrate が落ちると、それまでに起こした PG の container と auth の compose を止め、0 以外で終わる",
    () => {
      const stubs = qaServeStubs();
      const result = run(REPO_ROOT, "bash", [QA_SERVE, "serve"], stubs.env());

      expect({
        failed: result.status !== 0,
        startedPg: stubs
          .linesOf("calls")
          .includes("run postgres:16.8-alpine3.21"),
        startedAuth: stubs.linesOf("calls").includes("compose --wait"),
        containers: stubs.linesOf("containers"),
        compose: stubs.linesOf("compose"),
      }).toEqual({
        failed: true,
        startedPg: true,
        startedAuth: true,
        containers: [],
        compose: [],
      });
    },
    SLOW_TEST_TIMEOUT,
  );

  it(
    "down は、serve が起こしていない port 3000 の listener の process を止めない",
    () => {
      const stubs = qaServeStubs();
      const listener = spawn("sleep", ["600"], { detached: true });
      const pid = listener.pid;
      if (pid === undefined) {
        throw new Error(
          "port 3000 の listener の代わりの process を起こせない",
        );
      }
      try {
        run(
          REPO_ROOT,
          "bash",
          [QA_SERVE, "down"],
          stubs.env({ QA_STUB_LISTENER: String(pid) }),
        );

        expect(isRunning(pid)).toBe(true);
      } finally {
        listener.kill();
      }
    },
    SLOW_TEST_TIMEOUT,
  );
});

const E2E_COMPOSE = "docker-compose.e2e.yml";

type ResolvedService = Readonly<{
  command: readonly string[];
  environment?: Readonly<Record<string, string | null>>;
}>;

const runE2eServiceCommand = (serviceCommand: string | undefined) => {
  const { E2E_SERVICE_COMMAND: _, ...withoutCommand } = process.env;
  const env =
    serviceCommand === undefined
      ? withoutCommand
      : { ...withoutCommand, E2E_SERVICE_COMMAND: serviceCommand };
  const resolved = spawnSync(
    "docker",
    ["compose", "-f", E2E_COMPOSE, "config", "--format", "json"],
    { cwd: REPO_ROOT, encoding: "utf8", env },
  );
  if (resolved.status !== 0) {
    throw new Error(
      `docker-compose.e2e.yml の設定を解けない: ${resolved.stderr}`,
    );
  }
  const service: ResolvedService = JSON.parse(resolved.stdout).services.e2e;
  const [shell, ...args] = service.command.map((arg) =>
    arg.replaceAll("$$", "$"),
  );
  if (shell === undefined) {
    throw new Error("e2e の service に command が無い");
  }
  return run(REPO_ROOT, shell, args, {
    PATH: process.env.PATH,
    ...Object.fromEntries(
      Object.entries(service.environment ?? {}).map(([name, value]) => [
        name,
        value ?? "",
      ]),
    ),
  });
};

describe("#722 12-11 e2e の compose の command", () => {
  it("E2E_SERVICE_COMMAND を渡さずに解いた docker-compose.e2e.yml の e2e の service の command は、流すと 0 以外で終わる", () => {
    expect(runE2eServiceCommand(undefined).status).not.toBe(0);
  });

  it("E2E_SERVICE_COMMAND を渡して解いた docker-compose.e2e.yml の e2e の service の command は、流すとその値を流す", () => {
    expect(runE2eServiceCommand("echo e2e の command を流した")).toEqual({
      status: 0,
      output: "e2e の command を流した\n",
    });
  });
});
