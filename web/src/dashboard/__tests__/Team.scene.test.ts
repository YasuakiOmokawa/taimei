import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { describe, it } from "vitest";
import { SkillId, TeamId } from "../../../../db/ids";
import type { TeamPage as Team } from "../../../../src/spa-contract";
import { runScoped } from "../../shared/__tests__/effect-ui-runners";
import * as AsyncData from "../async-data";
import * as Mutation from "../mutation";
import { TeamPage, TeamPageEvents } from "../pages/Team";
import { IDLE_TEAM_PAGE } from "./idle-team-page";

const TEAM_ID = TeamId.make("00000000-0000-4000-8000-0000000000aa");
const ME = { userId: "u_1", name: "山田 花子" };
const COLLEAGUE = { userId: "u_3", name: "鈴木 一郎" };
const DESIGN = {
  id: SkillId.make("00000000-0000-4000-8000-000000000a01"),
  name: "設計",
};
const BUILD = {
  id: SkillId.make("00000000-0000-4000-8000-000000000a02"),
  name: "実装",
};

const COLLEAGUE_DESIGN = {
  userId: COLLEAGUE.userId,
  skillId: DESIGN.id,
  level: 3 as const,
  wantsToLearn: true,
};

const TEAM = {
  id: TEAM_ID,
  name: "開発",
  skills: [DESIGN, BUILD],
  assignedUserIds: [ME.userId, COLLEAGUE.userId],
  levels: [
    {
      userId: ME.userId,
      skillId: DESIGN.id,
      level: 2 as const,
      wantsToLearn: false,
    },
    COLLEAGUE_DESIGN,
  ],
};

const LOADED: Team = { team: TEAM, members: [ME, COLLEAGUE] };

type Props = Parameters<typeof HtmlScene.make<typeof TeamPage>>[1];

const shown = (data: Team): Props["team"] => ({
  _tag: "Shown",
  request: 1,
  data: AsyncData.Success({ data }),
});

const PROPS: Props = {
  ...IDLE_TEAM_PAGE,
  teamId: TEAM_ID,
  myUserId: ME.userId,
  team: shown(LOADED),
  teamsHref: "/teams-from-application",
};

const inScene = (
  props: Partial<Props>,
  check: (s: HtmlScene.Steps<typeof TeamPage>) => unknown,
) =>
  runScoped(
    Effect.map(HtmlScene.make(TeamPage, { ...PROPS, ...props }), (s) => {
      check(s);
    }),
  );

const savingAs =
  (saving: Mutation.Model) =>
  (props: Props): Props => ({
    ...props,
    mutations: { ...props.mutations, SaveMyLevels: saving },
  });

const nth = (locator: Locator.Locator, index: number) =>
  Locator.make(
    `${locator.description} の ${index} 番目`,
    <N extends Locator.Node>(root: N) =>
      Locator.all(root, locator).slice(index, index + 1),
  );

const within = (container: Locator.Locator, tag: string) =>
  Locator.inside(container, Locator.tag(tag));

const headings = HtmlLocator.role("heading");
const teamsLink = HtmlLocator.role("link", { name: "チーム" });
const loading = HtmlLocator.role("status");
const forms = Locator.tag("form");
const buttons = HtmlLocator.role("button");
const alert = HtmlLocator.role("alert");
const saveButton = HtmlLocator.role("button", { name: "保存" });
const myRow = nth(within(Locator.tag("tbody"), "tr"), 0);
const levelSelectOf = (skillName: string) =>
  HtmlLocator.label(`${skillName} のレベル`);
const wantsToLearnOf = (skillName: string) =>
  HtmlLocator.label(`${skillName} を学びたい`);

const saveOf = (
  entries: Extract<Mutation.Sent, { _tag: "SaveMyLevels" }>["entries"],
) =>
  Mutation.Sent.SaveMyLevels({
    teamId: TEAM_ID,
    myUserId: ME.userId,
    entries,
  });

describe("星取表", () => {
  it("見出しの名前、application が渡した行き先への戻る link、メンバーとスキルの表、偏りと学びたいの行を描く", () =>
    inScene({}, (s) =>
      s
        .expect(HtmlLocator.role("heading", { level: 1 }))
        .toHaveText("開発")
        .expect(teamsLink)
        .toHaveAttribute("href", "/teams-from-application")
        .expect(HtmlLocator.role("heading", { name: "星取表" }))
        .toExist()
        .expect(within(Locator.tag("thead"), "th"))
        .toHaveCount(3)
        .expect(myRow)
        .toHaveText(`${ME.name}○一人でできる—未記入`)
        .expect(nth(within(Locator.tag("tbody"), "tr"), 1))
        .toHaveText(`${COLLEAGUE.name}◎学教えられる、学びたい—未記入`)
        .expect(nth(within(Locator.tag("tfoot"), "td"), 0))
        .toHaveText("")
        .expect(nth(within(Locator.tag("tfoot"), "td"), 1))
        .toHaveText("偏り")
        .expect(nth(within(Locator.tag("tfoot"), "td"), 2))
        .toHaveText("1"),
    ));

  it("スキルが無い時は、表の代わりに案内を描く", () =>
    inScene(
      {
        team: shown({
          team: { ...TEAM, skills: [], levels: [] },
          members: [ME],
        }),
      },
      (s) =>
        s
          .expect(
            Locator.text(
              "下のスキルを足してメンバーを割り当てると、ここに星取表が出ます",
            ),
          )
          .toExist()
          .expect(Locator.tag("table"))
          .toHaveCount(0),
    ));

  it.each<[string, Props["team"]]>([
    [
      "まだ取得していない",
      { _tag: "Empty", request: 0, data: AsyncData.Idle() },
    ],
    ["取得中", { _tag: "Loading", request: 1, data: AsyncData.Loading() }],
  ])("%s 時は、戻る link と読み込み中の文言だけを描く", (_, team) =>
    inScene({ team }, (s) =>
      s
        .expect(teamsLink)
        .toExist()
        .expect(loading)
        .toHaveCount(1)
        .expect(headings)
        .toHaveCount(0),
    ),
  );

  it("取得の失敗は、渡された文言を描き、見出しを描かない", () =>
    inScene(
      {
        team: {
          _tag: "Failed",
          request: 1,
          data: AsyncData.Failure({ error: "チームが見つかりません" }),
        },
      },
      (s) =>
        s
          .expect(Locator.text("チームが見つかりません"))
          .toExist()
          .expect(headings)
          .toHaveCount(0),
    ));
});

describe("自分のレベルの form", () => {
  it("割り当てられていなければ、form を描かない", () =>
    inScene(
      {
        team: shown({
          ...LOADED,
          team: { ...TEAM, assignedUserIds: [COLLEAGUE.userId] },
        }),
      },
      (s) => s.expect(forms).toHaveCount(0).expect(buttons).toHaveCount(0),
    ));

  it("記入済みのスキルは保存したレベルを選び、未記入のスキルは「—: 未記入」を選ぶ", () =>
    inScene({}, (s) =>
      s
        .expect(levelSelectOf(DESIGN.name))
        .toHaveValue("2")
        .expect(within(levelSelectOf(DESIGN.name), "option"))
        .toHaveCount(4)
        .expect(levelSelectOf(BUILD.name))
        .toHaveValue("")
        .expect(nth(within(levelSelectOf(BUILD.name), "option"), 0))
        .toHaveText("—: 未記入")
        .expect(wantsToLearnOf(DESIGN.name))
        .toBeChecked(false),
    ));

  it("失敗すると、alert に文言を描き、自分の行を保存した値に戻し、記入した値を残す", () => {
    const sent = saveOf([
      { skillId: DESIGN.id, level: 3, wantsToLearn: false },
    ]);

    return inScene({}, (s) =>
      s
        .change(levelSelectOf(DESIGN.name), "3")
        .submit(saveButton)
        .emitted(TeamPageEvents.Submitted({ sent }))
        .props(
          savingAs(
            Mutation.Model.Submitting({
              sent,
              restoredOnCancel: Mutation.Model.Idle(),
            }),
          ),
        )
        .expect(myRow)
        .toHaveText(/◎/)
        .props(
          savingAs(
            Mutation.Model.Rejected({ message: "保存できませんでした" }),
          ),
        )
        .expect(alert)
        .toHaveText("保存できませんでした")
        .expect(myRow)
        .toHaveText(/○/)
        .expect(levelSelectOf(DESIGN.name))
        .toHaveValue("3"),
    );
  });

  it("未記入を選んだ下書きは、そのスキルが記入済みになると、記入済みの値を出して送る", () => {
    const sent = saveOf([
      { skillId: DESIGN.id, level: 2, wantsToLearn: false },
    ]);

    return inScene(
      {
        team: shown({
          ...LOADED,
          team: { ...TEAM, levels: [COLLEAGUE_DESIGN] },
        }),
      },
      (s) =>
        s
          .change(levelSelectOf(DESIGN.name), "")
          .expect(levelSelectOf(DESIGN.name))
          .toHaveValue("")
          .props((props) => ({ ...props, team: shown(LOADED) }))
          .expect(levelSelectOf(DESIGN.name))
          .toHaveValue("2")
          .submit(saveButton)
          .emitted(TeamPageEvents.Submitted({ sent }))
          .props(
            savingAs(
              Mutation.Model.Rejected({ message: "保存できませんでした" }),
            ),
          )
          .expect(alert)
          .toHaveCount(1),
    );
  });
});
