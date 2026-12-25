import type { Browser, BrowserContextOptions, Page } from "@playwright/test";
import type { DashboardRoute } from "../../web/src/app/dashboard/route";
import {
  assignMember,
  insertLevel,
  insertSkill,
  insertTeam,
} from "../db/app-client";
import { expect, test } from "./utils/fixtures";
import { expectStartedDashboard } from "./utils/started-dashboard";
import {
  RELEASING_EFFECT_UI_DASHBOARD,
  releasedFeaturesOf,
} from "./utils/tags";
import { companyOfNewOwner, createUser } from "./utils/testing-auth";

type User = Awaited<ReturnType<typeof createUser>>;

type PathByRoute = {
  Home: "/dashboard";
  Teams: "/dashboard/teams";
  Team: `/dashboard/teams/${string}`;
  Members: "/dashboard/members";
  NotFound: "/dashboard/no-such-page";
};

type State<Path extends string = string> = {
  readonly name: string;
  readonly arrange: () => Promise<{
    readonly user: User;
    readonly path: Path;
  }>;
  readonly intercept?: (
    page: Page,
    releasedFeatures: ReturnType<typeof releasedFeaturesOf>,
  ) => Promise<unknown>;
  readonly shows: string;
  readonly act?: (page: Page) => Promise<unknown>;
};

const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
];

const ownerAt =
  <Path extends string>(path: Path) =>
  async () => ({
    user: await createUser({ name: "所有者" }),
    path,
  });

const memberOf = (companyId: string, name = "メンバー") =>
  createUser({ companies: [{ companyId, role: "MEMBER" }], name });

const teamWithLevels = async () => {
  const owner = await createUser({ name: "所有者" });
  const companyId = owner.companyIds[0];
  const member = await memberOf(companyId);
  const teamId = await insertTeam(companyId, "開発");
  const designId = await insertSkill(companyId, teamId, "設計");
  const buildId = await insertSkill(companyId, teamId, "実装");
  await assignMember(companyId, teamId, member.userId);
  await assignMember(companyId, teamId, owner.userId);
  await insertLevel(companyId, teamId, designId, member.userId, 2);
  await insertLevel(companyId, teamId, buildId, owner.userId, 3);
  return { owner, member, path: `/dashboard/teams/${teamId}` as const };
};

const STATES_BY_ROUTE: {
  readonly [Route in DashboardRoute["_tag"]]: readonly [
    State<PathByRoute[Route]>,
    ...State<PathByRoute[Route]>[],
  ];
} = {
  Home: [
    {
      name: "一覧へ置き換わる /dashboard",
      arrange: ownerAt("/dashboard"),
      shows: "まだチームがありません",
    },
  ],
  Teams: [
    {
      name: "自分の情報を取得できない",
      arrange: ownerAt("/dashboard/teams"),
      intercept: (page, releasedFeatures) =>
        page.route("**/api/me", (route) =>
          route.fulfill({ status: 500, json: { releasedFeatures } }),
        ),
      shows: "画面を読み込めませんでした",
    },
    {
      name: "チームのある一覧",
      arrange: async () => {
        const user = await createUser({ name: "所有者" });
        await insertTeam(user.companyIds[0], "開発");
        await insertTeam(user.companyIds[0], "営業");
        return { user, path: "/dashboard/teams" };
      },
      shows: "営業",
    },
    {
      name: "チームの無い一覧 (管理者)",
      arrange: ownerAt("/dashboard/teams"),
      shows: "まだチームがありません",
    },
    {
      name: "割り当てられていないメンバーの一覧",
      arrange: async () => ({
        user: await memberOf(await companyOfNewOwner()),
        path: "/dashboard/teams",
      }),
      shows: "まだどのチームにも割り当てられていません",
    },
    {
      name: "取得を待っている一覧",
      arrange: ownerAt("/dashboard/teams"),
      intercept: (page) => page.route("**/api/teams", () => {}),
      shows: "読み込み中…",
    },
    {
      name: "取得できない一覧",
      arrange: ownerAt("/dashboard/teams"),
      intercept: (page) =>
        page.route("**/api/teams", (route) => route.fulfill({ status: 500 })),
      shows: "チームを取得できませんでした",
    },
  ],
  Team: [
    {
      name: "割り当てられたメンバーが見る、記入のあるチーム",
      arrange: async () => {
        const { member, path } = await teamWithLevels();
        return { user: member, path };
      },
      shows: "自分のレベル",
    },
    {
      name: "スキルの無いチーム (割り当てられたメンバー)",
      arrange: async () => {
        const companyId = await companyOfNewOwner();
        const user = await memberOf(companyId);
        const teamId = await insertTeam(companyId, "開発");
        await assignMember(companyId, teamId, user.userId);
        return { user, path: `/dashboard/teams/${teamId}` as const };
      },
      shows: "スキルがありません",
    },
    {
      name: "取得を待っているチーム",
      arrange: ownerAt("/dashboard/teams/00000000-0000-4000-8000-000000000000"),
      intercept: (page) => page.route("**/api/teams/*", () => {}),
      shows: "読み込み中…",
    },
    {
      name: "見つからないチーム",
      arrange: ownerAt("/dashboard/teams/00000000-0000-4000-8000-000000000000"),
      shows: "チームが見つかりません",
    },
    {
      name: "レベルを選び、保存に失敗したチーム",
      arrange: async () => {
        const { member, path } = await teamWithLevels();
        return { user: member, path };
      },
      intercept: (page) =>
        page.route("**/api/teams/*/my-levels", (route) =>
          route.fulfill({ status: 403, json: { _tag: "NotAssigned" } }),
        ),
      shows: "自分のレベル",
      act: async (page) => {
        await page
          .getByLabel("設計 のレベル", { exact: true })
          .selectOption("3");
        await page.getByLabel("実装 を学びたい", { exact: true }).check();
        await page.getByRole("button", { name: "保存", exact: true }).click();
        await expect(page.getByRole("alert")).toBeVisible();
      },
    },
    {
      name: "管理者が見る、記入のあるチーム",
      arrange: async () => {
        const { owner, path } = await teamWithLevels();
        return { user: owner, path };
      },
      shows: "チームを削除",
    },
    {
      name: "管理者が見る、何も無いチーム",
      arrange: async () => {
        const user = await createUser({ name: "所有者" });
        const teamId = await insertTeam(user.companyIds[0], "開発");
        return { user, path: `/dashboard/teams/${teamId}` as const };
      },
      shows: "割り当てたメンバーがいません",
    },
    {
      name: "管理者が見る、事業所にいない人と候補のあるチーム",
      arrange: async () => {
        const user = await createUser({ name: "所有者" });
        const companyId = user.companyIds[0];
        await memberOf(companyId, "候補");
        const teamId = await insertTeam(companyId, "開発");
        await insertSkill(companyId, teamId, "設計");
        await assignMember(companyId, teamId, user.userId);
        await assignMember(companyId, teamId, "departed");
        return { user, path: `/dashboard/teams/${teamId}` as const };
      },
      shows: "事業所にいない人の割り当て",
    },
    {
      name: "全ての更新に失敗した後のチーム",
      arrange: async () => {
        const user = await createUser({ name: "所有者" });
        const companyId = user.companyIds[0];
        await memberOf(companyId, "候補");
        const teamId = await insertTeam(companyId, "開発");
        await insertSkill(companyId, teamId, "設計");
        await assignMember(companyId, teamId, user.userId);
        return { user, path: `/dashboard/teams/${teamId}` as const };
      },
      intercept: (page) =>
        page.route(/\/api\/(teams|skills)\//, (route) =>
          route.request().method() === "GET"
            ? route.continue()
            : route.fulfill({ status: 500 }),
        ),
      shows: "チームを削除",
      act: async (page) => {
        page.on("dialog", (dialog) => void dialog.accept());
        await page.getByLabel("スキル名", { exact: true }).fill("実装");
        await page.getByLabel("チーム名", { exact: true }).fill("営業");
        for (const name of [
          "スキルを足す",
          "設計 を削除",
          "割り当てる",
          "所有者 を外す",
          "名前を変える",
          "チームを削除",
          "保存",
        ]) {
          await page.getByRole("button", { name, exact: true }).click();
        }
        await expect(page.getByRole("alert")).toHaveCount(7);
      },
    },
    {
      name: "取り直しを待っている間のチーム",
      arrange: async () => {
        const { owner, path } = await teamWithLevels();
        return { user: owner, path };
      },
      intercept: async (page) => {
        let teamGets = 0;
        await page.route(/\/api\/teams\/[^/]+$/, (route) => {
          teamGets += 1;
          return teamGets === 1 ? route.continue() : undefined;
        });
        await page.route("**/api/teams/*/skills", (route) =>
          route.fulfill({ json: {} }),
        );
      },
      shows: "チームを削除",
      act: async (page) => {
        await page.getByLabel("スキル名", { exact: true }).fill("試験");
        await page
          .getByRole("button", { name: "スキルを足す", exact: true })
          .click();
        await expect(
          page.getByRole("button", { name: "名前を変える", exact: true }),
        ).toHaveAttribute("aria-disabled", "true");
        await expect(page.getByLabel("スキル名", { exact: true })).toHaveValue(
          "",
        );
      },
    },
  ],
  Members: [
    {
      name: "メンバーの一覧",
      arrange: async () => {
        const companyId = await companyOfNewOwner();
        return { user: await memberOf(companyId), path: "/dashboard/members" };
      },
      shows: "メールアドレス",
    },
    {
      name: "役割の違う人のいるメンバーの一覧",
      arrange: async () => {
        const user = await createUser({ name: "所有者" });
        const companyId = user.companyIds[0];
        await createUser({
          companies: [{ companyId, role: "ADMIN" }],
          name: "管理者",
        });
        await memberOf(companyId);
        return { user, path: "/dashboard/members" };
      },
      shows: "メールアドレス",
    },
    {
      name: "取得を待っているメンバーの一覧",
      arrange: ownerAt("/dashboard/members"),
      intercept: (page) => page.route("**/api/members", () => {}),
      shows: "読み込み中…",
    },
    {
      name: "取得できないメンバーの一覧",
      arrange: ownerAt("/dashboard/members"),
      intercept: (page) =>
        page.route("**/api/members", (route) => route.fulfill({ status: 500 })),
      shows: "メンバー一覧を取得できませんでした",
    },
  ],
  NotFound: [
    {
      name: "見つからない path",
      arrange: ownerAt("/dashboard/no-such-page"),
      shows: "Not Found",
    },
  ],
};

const opened = async (
  browser: Browser,
  options: BrowserContextOptions,
  { intercept, shows, act }: State,
  path: string,
) => {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const releasedFeatures = releasedFeaturesOf(options.extraHTTPHeaders);
  await intercept?.(page, releasedFeatures);
  await page.goto(path);
  await expect(page.getByText(shows).first()).toBeVisible();
  await expectStartedDashboard(page, releasedFeatures);
  await act?.(page);
  await page.mouse.move(0, 0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => document.fonts.ready);
  return page;
};

const screenshotOf = (page: Page) =>
  page.screenshot({ fullPage: true, animations: "disabled" });

const STATES = Object.entries(STATES_BY_ROUTE).flatMap(([route, states]) =>
  states.map((state: State) => ({ route, state })),
);

for (const { route, state } of STATES) {
  for (const viewport of VIEWPORTS) {
    test(
      `${route}: ${state.name} (幅 ${viewport.width}) は、今の dashboard と新しい dashboard とで、画素と読み上げが同じ`,
      { tag: "@dashboard-parity" },
      async ({ browser, signIn }, testInfo) => {
        const { user, path } = await state.arrange();
        const storageState = await (await signIn(user)).storageState();
        const [before, after] = await Promise.all(
          [{}, RELEASING_EFFECT_UI_DASHBOARD].map((extraHTTPHeaders) =>
            opened(
              browser,
              { storageState, viewport, extraHTTPHeaders },
              state,
              path,
            ),
          ),
        );

        expect(await after.title()).toBe(await before.title());
        expect(await after.locator("body").ariaSnapshot()).toBe(
          await before.locator("body").ariaSnapshot(),
        );
        const shown: Record<"before" | "after", Buffer> = {
          before: Buffer.of(),
          after: Buffer.of(),
        };
        await expect
          .poll(async () => {
            shown.before = await screenshotOf(before);
            shown.after = await screenshotOf(after);
            return shown.after.equals(shown.before);
          })
          .toBe(true)
          .catch(async (error: unknown) => {
            for (const [side, body] of Object.entries(shown)) {
              await testInfo.attach(side, { body, contentType: "image/png" });
            }
            throw error;
          });
        await Promise.all(
          [before, after].map((page) => page.context().close()),
        );
      },
    );
  }
}
