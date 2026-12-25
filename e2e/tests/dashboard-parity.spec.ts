import type { Browser, BrowserContextOptions, Page } from "@playwright/test";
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
  type Tag,
  UNMIGRATED_TAGS,
} from "./utils/tags";
import { companyOfNewOwner, createUser } from "./utils/testing-auth";

type User = Awaited<ReturnType<typeof createUser>>;

type State = {
  readonly name: string;
  readonly tag: Tag;
  readonly arrange: () => Promise<{
    readonly user: User;
    readonly path: string;
  }>;
  readonly intercept?: (
    page: Page,
    releasedFeatures: ReturnType<typeof releasedFeaturesOf>,
  ) => Promise<unknown>;
  readonly shows: string;
};

const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
];

const ownerAt = (path: string) => async () => ({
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
  return { owner, member, path: `/dashboard/teams/${teamId}` };
};

const STATES: readonly State[] = [
  {
    name: "自分の情報を取得できない",
    tag: "@dashboard-frame",
    arrange: ownerAt("/dashboard/teams"),
    intercept: (page, releasedFeatures) =>
      page.route("**/api/me", (route) =>
        route.fulfill({ status: 500, json: { releasedFeatures } }),
      ),
    shows: "画面を読み込めませんでした",
  },
  {
    name: "見つからない path",
    tag: "@dashboard-frame",
    arrange: ownerAt("/dashboard/no-such-page"),
    shows: "Not Found",
  },
  {
    name: "チームのある一覧",
    tag: "@teams",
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
    tag: "@teams",
    arrange: ownerAt("/dashboard/teams"),
    shows: "まだチームがありません",
  },
  {
    name: "割り当てられていないメンバーの一覧",
    tag: "@teams",
    arrange: async () => ({
      user: await memberOf(await companyOfNewOwner()),
      path: "/dashboard/teams",
    }),
    shows: "まだどのチームにも割り当てられていません",
  },
  {
    name: "取得を待っている一覧",
    tag: "@teams",
    arrange: ownerAt("/dashboard/teams"),
    intercept: (page) => page.route("**/api/teams", () => {}),
    shows: "読み込み中…",
  },
  {
    name: "取得できない一覧",
    tag: "@teams",
    arrange: ownerAt("/dashboard/teams"),
    intercept: (page) =>
      page.route("**/api/teams", (route) => route.fulfill({ status: 500 })),
    shows: "チームを取得できませんでした",
  },
  {
    name: "割り当てられたメンバーが見る、記入のあるチーム",
    tag: "@team",
    arrange: async () => {
      const { member, path } = await teamWithLevels();
      return { user: member, path };
    },
    shows: "自分のレベル",
  },
  {
    name: "管理者が見る、記入のあるチーム",
    tag: "@team-management",
    arrange: async () => {
      const { owner, path } = await teamWithLevels();
      return { user: owner, path };
    },
    shows: "チームを削除",
  },
  {
    name: "メンバーの一覧",
    tag: "@members",
    arrange: async () => {
      const companyId = await companyOfNewOwner();
      return { user: await memberOf(companyId), path: "/dashboard/members" };
    },
    shows: "メールアドレス",
  },
];

const opened = async (
  browser: Browser,
  options: BrowserContextOptions,
  { intercept, shows }: State,
  path: string,
) => {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const releasedFeatures = releasedFeaturesOf(options.extraHTTPHeaders);
  await intercept?.(page, releasedFeatures);
  await page.goto(path);
  await expect(page.getByText(shows).first()).toBeVisible();
  await expectStartedDashboard(page, releasedFeatures);
  await page.evaluate(() => document.fonts.ready);
  return page;
};

const screenshotOf = (page: Page) =>
  page.screenshot({ fullPage: true, animations: "disabled" });

for (const state of STATES) {
  for (const viewport of VIEWPORTS) {
    test(
      `${state.name} (幅 ${viewport.width}) は、今の dashboard と新しい dashboard とで、画素と読み上げが同じ`,
      { tag: state.tag },
      async ({ browser, signIn }, testInfo) => {
        const { user, path } = await state.arrange();
        const storageState = await (await signIn(user)).storageState();
        const isUnmigrated = UNMIGRATED_TAGS.some((tag) => tag === state.tag);
        const [before, after] = await Promise.all(
          [{}, isUnmigrated ? {} : RELEASING_EFFECT_UI_DASHBOARD].map(
            (extraHTTPHeaders) =>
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
