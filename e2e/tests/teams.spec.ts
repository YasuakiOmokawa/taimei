import type { Locator, Page } from "@playwright/test";
import {
  assignMember,
  insertLevel,
  insertSkill,
  insertTeam,
} from "../db/app-client";
import { expect, type SignIn, test } from "./utils/fixtures";
import {
  companyOfNewOwner,
  createUser,
  setCurrentCompany,
} from "./utils/testing-auth";

const unique = (name: string) => `${name} ${crypto.randomUUID()}`;

const link = (page: Page, name: string) =>
  page.getByRole("link", { name, exact: true });

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

const field = (page: Page, name: string) =>
  page.getByLabel(name, { exact: true });

const matrixRowOf = (page: Page, name: string) =>
  page.getByRole("row").filter({ hasText: name });

const teamTitle = (page: Page, name: string) =>
  page.getByRole("heading", { name, exact: true, level: 1 });

const openTeams = async (page: Page) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard\/teams$/);
  await expect(teamTitle(page, "チーム")).toBeVisible();
};

test("自社のチームが一覧に出て、他の事業所のチームは画面にも API にも出ず、URL を開いても見つからない", async ({
  signIn,
}) => {
  const me = await createUser();
  const [teamA, teamB] = [unique("A のチーム"), unique("B のチーム")];
  const teamAId = await insertTeam(me.companyIds[0], teamA);
  const teamBId = await insertTeam(await companyOfNewOwner(), teamB);
  const context = await signIn(me);
  const page = await context.newPage();

  await openTeams(page);

  await expect(link(page, teamA)).toHaveAttribute(
    "href",
    `/dashboard/teams/${teamAId}`,
  );
  await expect(link(page, teamB)).toHaveCount(0);
  const listed = await (await context.request.get("/api/teams")).text();
  expect(listed).toContain(teamAId);
  expect(listed).not.toContain(teamBId);

  await page.goto(`/dashboard/teams/${teamBId}`);

  await expect(page.getByText("チームが見つかりません")).toBeVisible();
  const response = await context.request.get(`/api/teams/${teamBId}`);
  expect(response.status()).toBe(404);
});

const ownerOfTwoCompanies = async (signIn: SignIn) => {
  const me = await createUser({
    companies: [{ role: "OWNER" }, { role: "OWNER" }],
  });
  const [companyA, companyB] = me.companyIds;
  const [teamA, teamB] = [unique("A のチーム"), unique("B のチーム")];
  await insertTeam(companyA, teamA);
  await insertTeam(companyB, teamB);
  const context = await signIn(me);
  const page = await context.newPage();
  await openTeams(page);
  await expect(link(page, teamA)).toHaveCount(1);
  await setCurrentCompany({ userId: me.userId, companyId: companyB });
  return { context, page, teamA, teamB };
};

test("事業所を切り替えると、SPA の中の移動で受けた応答の session の変化で再読み込みし、切り替えた先の事業所のチームだけが出る (ADR-0004 の場面 5)", async ({
  signIn,
}) => {
  const { page, teamA, teamB } = await ownerOfTwoCompanies(signIn);

  const reloadedBySessionChange = page.waitForEvent("load");
  await link(page, "チーム").click();
  await reloadedBySessionChange;

  await expect(link(page, teamB)).toHaveCount(1);
  await expect(link(page, teamA)).toHaveCount(0);
});

test("別のタブで事業所を切り替えた後に古いタブでチームを作っても、切り替えた先の事業所に作らず再読み込みする", async ({
  signIn,
}) => {
  const { context, page, teamB } = await ownerOfTwoCompanies(signIn);
  const notCreated = unique("作らないチーム");

  const reloadedBySessionChange = page.waitForEvent("load");
  await field(page, "チーム名").fill(notCreated);
  await button(page, "チームを作る").click();
  await reloadedBySessionChange;

  await expect(link(page, teamB)).toBeVisible();
  const teamsOfB = await (await context.request.get("/api/teams")).text();
  expect(teamsOfB).toContain(teamB);
  expect(teamsOfB).not.toContain(notCreated);
});

test("メンバーは一覧からチームを開いて自分と同僚の記入を見て、保存した自分のレベルは再読み込みしても残る", async ({
  signIn,
}) => {
  const [teamName, myName, colleagueName] = [
    unique("開発"),
    unique("自分"),
    unique("同僚"),
  ];
  const colleague = await createUser({ name: colleagueName });
  const [companyId] = colleague.companyIds;
  const me = await createUser({
    companies: [{ companyId, role: "MEMBER" }],
    name: myName,
  });
  const teamId = await insertTeam(companyId, teamName);
  const skillId = await insertSkill(companyId, teamId, "設計");
  for (const { userId, level } of [
    { userId: me.userId, level: 2 },
    { userId: colleague.userId, level: 3 },
  ]) {
    await assignMember(companyId, teamId, userId);
    await insertLevel(companyId, teamId, skillId, userId, level);
  }
  const page = await (await signIn(me)).newPage();
  await openTeams(page);

  await link(page, teamName).click();

  await expect(page).toHaveURL(new RegExp(`/dashboard/teams/${teamId}$`));
  await expect(teamTitle(page, teamName)).toBeVisible();
  await expect(matrixRowOf(page, myName)).toContainText("○");
  await expect(matrixRowOf(page, colleagueName)).toContainText("◎");

  await field(page, "設計 のレベル").selectOption("3");
  await field(page, "設計 を学びたい").check();
  await button(page, "保存").click();

  await expect(matrixRowOf(page, myName)).toContainText("◎学");
  await expect(button(page, "保存")).toBeEnabled();

  await page.reload();

  await expect(matrixRowOf(page, myName)).toContainText("◎学");
});

test("管理者はチームを作って名前を変え、スキルと割り当てを足して外し、確認の後にチームを消す", async ({
  signIn,
}) => {
  const [created, renamed, myName] = [
    unique("新しいチーム"),
    unique("新しい名前"),
    unique("自分"),
  ];
  const me = await createUser({ name: myName });
  const page = await (await signIn(me)).newPage();
  const confirmations: string[] = [];
  page.on("dialog", (dialog) => {
    confirmations.push(dialog.message());
    void dialog.accept();
  });
  await openTeams(page);

  await field(page, "チーム名").fill(created);
  await button(page, "チームを作る").click();
  await expect(teamTitle(page, created)).toBeVisible();

  await field(page, "チーム名").fill(`  ${renamed}  `);
  await button(page, "名前を変える").click();
  await expect(teamTitle(page, renamed)).toBeVisible();

  await field(page, "スキル名").fill("設計");
  await button(page, "スキルを足す").click();
  await expect(button(page, "設計 を削除")).toBeVisible();

  await field(page, "割り当てるメンバー").selectOption(me.userId);
  await button(page, "割り当てる").click();
  await expect(matrixRowOf(page, myName)).toBeVisible();

  await button(page, `${myName} を外す`).click();
  await expect(matrixRowOf(page, myName)).toHaveCount(0);

  await button(page, "設計 を削除").click();
  await expect(button(page, "設計 を削除")).toHaveCount(0);

  await button(page, "チームを削除").click();
  await expect(page).toHaveURL(/\/dashboard\/teams$/);
  await expect(page.getByText("まだチームがありません")).toBeVisible();
  expect(confirmations).toEqual([
    `${myName} をこのチームから外します。このチームに記入したレベルも消え、元に戻せません。`,
    "スキル「設計」を削除します。このスキルに記入したレベルも消え、元に戻せません。",
    `「${renamed}」を削除します。スキル・割り当て・記入したレベルも消え、元に戻せません。`,
  ]);
});

test("最初の表示では、JS を待たずに始めた API の応答を SPA が使い、画面の API を 1 回ずつしか呼ばない", async ({
  signIn,
}) => {
  const me = await createUser();
  const teamName = unique("開発");
  const teamId = await insertTeam(me.companyIds[0], teamName);
  const context = await signIn(me);
  const apiCallsOnOpening = async (
    path: string,
    shown: (page: Page) => Locator,
  ) => {
    const page = await context.newPage();
    const called: string[] = [];
    page.on("request", (request) => {
      const { pathname } = new URL(request.url());
      if (pathname.startsWith("/api/")) {
        called.push(pathname);
      }
    });
    await page.goto(path, { waitUntil: "networkidle" });
    await expect(shown(page)).toBeVisible();
    return called.sort();
  };

  expect(
    await apiCallsOnOpening("/dashboard/teams", (page) => link(page, teamName)),
  ).toEqual(["/api/me", "/api/teams"]);
  expect(
    await apiCallsOnOpening(`/dashboard/teams/${teamId}`, (page) =>
      teamTitle(page, teamName),
    ),
  ).toEqual(["/api/me", `/api/teams/${teamId}`]);
});

test.describe("SPA の JS が描く前の表示", () => {
  test.beforeEach(({ page }) =>
    page.route("**/assets/*.js", (route) => route.abort()),
  );

  test("prerender していない /dashboard/teams では、ランディングページを見せない", async ({
    page,
  }) => {
    await page.goto("/dashboard/teams");

    await expect(page).toHaveTitle("Taimei");
    await expect(page.locator("#root")).toBeEmpty();
  });

  test("prerender した / では、ランディングページを見せる", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(
      page.getByRole("heading", { name: /心安らかな/ }),
    ).toBeVisible();
  });
});
