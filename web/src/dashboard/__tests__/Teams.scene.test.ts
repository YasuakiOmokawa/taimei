import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { describe, it } from "vitest";
import { TeamId } from "../../../../db/ids";
import type { TeamList } from "../../../../src/spa-contract";
import { runScoped } from "../../shared/__tests__/effect-ui-runners";
import * as AsyncData from "../async-data";
import type { CacheSlot } from "../cache-slot";
import * as Mutation from "../mutation";
import { TeamsPage, TeamsPageEvents } from "../pages/Teams";

const DEVELOPMENT_TEAM_ID = TeamId.make("00000000-0000-4000-8000-0000000000aa");
const SALES_TEAM_ID = TeamId.make("00000000-0000-4000-8000-0000000000bb");

const TEAMS: TeamList = {
  teams: [
    { id: DEVELOPMENT_TEAM_ID, name: "開発" },
    { id: SALES_TEAM_ID, name: "営業" },
  ],
};

type Props = Parameters<typeof HtmlScene.make<typeof TeamsPage>>[1];

const PROPS: Props = {
  canManage: true,
  teams: {
    _tag: "Shown",
    request: 1,
    data: AsyncData.Success({ data: TEAMS }),
  },
  creation: Mutation.init(),
  teamHref: (teamId) => `/teams-from-application/${teamId}`,
};

const inScene = (
  props: Partial<Props>,
  check: (s: HtmlScene.Steps<typeof TeamsPage>) => unknown,
) =>
  runScoped(
    Effect.map(HtmlScene.make(TeamsPage, { ...PROPS, ...props }), (s) => {
      check(s);
    }),
  );

const nameInput = HtmlLocator.role("textbox", { name: "チーム名" });
const createButton = HtmlLocator.role("button", { name: "チームを作る" });
const teamLinks = HtmlLocator.role("link");
const teamLink = (name: string) => HtmlLocator.role("link", { name });
const loading = HtmlLocator.role("status");
const alert = HtmlLocator.role("alert");

const submitting = (name: string) =>
  Mutation.Model.Submitting({
    sent: Mutation.Sent.CreateTeam({ name }),
    restoredOnCancel: Mutation.Model.Idle(),
  });

describe("チームの一覧", () => {
  it("見出しと説明の文と、チームごとの名前の link を、application が渡した行き先で、渡された順に描く", () =>
    inScene({}, (s) =>
      s
        .expect(HtmlLocator.role("heading", { name: "チーム" }))
        .toHaveCount(1)
        .expect(
          Locator.text(
            "チームを開くと、星取表を見て自分のレベルを記入できます",
          ),
        )
        .toHaveCount(1)
        .expect(teamLinks)
        .toHaveCount(2)
        .expect(teamLink("開発"))
        .toHaveAttribute(
          "href",
          `/teams-from-application/${DEVELOPMENT_TEAM_ID}`,
        )
        .expect(teamLink("営業"))
        .toHaveAttribute("href", `/teams-from-application/${SALES_TEAM_ID}`)
        .expect(HtmlLocator.role("list"))
        .toHaveText("開発営業"),
    ));

  it.each([
    [
      "管理者",
      true,
      "まだチームがありません。チームを作ると、スキルを足してメンバーを割り当てられます",
    ],
    [
      "管理者でないメンバー",
      false,
      "まだどのチームにも割り当てられていません。管理者に割り当てを頼んでください",
    ],
  ])("一覧が空の時、%s にはその人への案内を描く", (_, canManage, guidance) =>
    inScene(
      {
        canManage,
        teams: {
          _tag: "Shown",
          request: 1,
          data: AsyncData.Success({ data: { teams: [] } }),
        },
      },
      (s) =>
        s
          .expect(Locator.text(guidance))
          .toHaveCount(1)
          .expect(teamLinks)
          .toBeAbsent(),
    ),
  );

  it.each<[string, CacheSlot<TeamList>]>([
    [
      "まだ取得していない",
      { _tag: "Empty", request: 0, data: AsyncData.Idle() },
    ],
    ["取得中", { _tag: "Loading", request: 1, data: AsyncData.Loading() }],
  ])("%s 時は、読み込み中の文言だけを描き、form も一覧も描かない", (_, teams) =>
    inScene({ teams }, (s) =>
      s
        .expect(loading)
        .toHaveCount(1)
        .expect(nameInput)
        .toBeAbsent()
        .expect(teamLinks)
        .toBeAbsent(),
    ),
  );

  it("取得の失敗は、渡された文言を描き、form を描かない", () =>
    inScene(
      {
        teams: {
          _tag: "Failed",
          request: 1,
          data: AsyncData.Failure({ error: "チームを取得できませんでした" }),
        },
      },
      (s) =>
        s
          .expect(Locator.text("チームを取得できませんでした"))
          .toHaveCount(1)
          .expect(nameInput)
          .toBeAbsent(),
    ));

  it.each<[string, CacheSlot<TeamList>]>([
    [
      "裏で取り直している間",
      {
        _tag: "Refreshing",
        request: 2,
        data: AsyncData.Refreshing({ data: TEAMS }),
      },
    ],
    [
      "裏の取り直しに失敗した後",
      {
        _tag: "RefreshFailed",
        request: 2,
        data: AsyncData.Stale({
          data: TEAMS,
          error: "チームを取得できませんでした",
        }),
      },
    ],
  ])("%s は、前の一覧と form を描き続ける", (_, teams) =>
    inScene({ teams }, (s) =>
      s
        .expect(teamLinks)
        .toHaveCount(2)
        .expect(nameInput)
        .toHaveCount(1)
        .expect(loading)
        .toBeAbsent(),
    ),
  );

  it("link に hover すると、そのチームの id を application に渡す", () =>
    inScene({}, (s) =>
      s
        .fire(teamLink("営業"), "pointerenter")
        .emitted(TeamsPageEvents.HoveredTeamLink({ teamId: SALES_TEAM_ID })),
    ));
});

describe("チームの作成の form", () => {
  it("管理者でなければ、form を描かず、一覧は描く", () =>
    inScene({ canManage: false }, (s) =>
      s
        .expect(nameInput)
        .toBeAbsent()
        .expect(HtmlLocator.role("button"))
        .toBeAbsent()
        .expect(teamLinks)
        .toHaveCount(2),
    ));

  it("空の名前で始まり、名前を入れて送信すると、入力した名前の作成を application に渡す", () =>
    inScene({}, (s) =>
      s
        .expect(nameInput)
        .toHaveValue("")
        .expect(createButton)
        .toHaveAttribute("aria-disabled", false)
        .type(nameInput, "開発")
        .submit(nameInput)
        .emitted(
          TeamsPageEvents.Submitted({
            sent: Mutation.Sent.CreateTeam({ name: "開発" }),
          }),
        ),
    ));

  it("作成の応答を待つ間に開き直すと、送った名前と無効な button を描く", () =>
    inScene({ creation: submitting("新しいチーム") }, (s) =>
      s
        .expect(nameInput)
        .toHaveValue("新しいチーム")
        .expect(createButton)
        .toHaveAttribute("aria-disabled", "true"),
    ));

  it("失敗すると、失敗の文言を alert に描き、入れた名前を残す", () =>
    inScene({}, (s) =>
      s
        .type(nameInput, "開発")
        .props({ ...PROPS, creation: submitting("開発") })
        .expect(alert)
        .toBeAbsent()
        .props({
          ...PROPS,
          creation: Mutation.Model.Rejected({
            message: "同じ名前がすでにあります",
          }),
        })
        .expect(alert)
        .toHaveText("同じ名前がすでにあります")
        .expect(nameInput)
        .toHaveValue("開発")
        .expect(createButton)
        .toHaveAttribute("aria-disabled", false),
    ));
});
