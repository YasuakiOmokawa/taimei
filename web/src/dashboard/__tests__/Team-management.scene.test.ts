import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { describe, it } from "vitest";
import { SkillId, TeamId } from "../../../../db/ids";
import { runScoped } from "../../shared/__tests__/effect-ui-runners";
import * as AsyncData from "../async-data";
import * as Mutation from "../mutation";
import { TeamPage, TeamPageEvents } from "../pages/Team";
import { IDLE_TEAM_PAGE } from "./idle-team-page";

const TEAM_ID = TeamId.make("00000000-0000-4000-8000-0000000000aa");
const ME = { userId: "u_1", name: "山田 花子" };
const COLLEAGUE = { userId: "u_3", name: "鈴木 一郎" };
const CANDIDATE = { userId: "u_4", name: "田中 三郎" };
const DESIGN = {
  id: SkillId.make("00000000-0000-4000-8000-000000000a01"),
  name: "設計",
};
const BUILD = {
  id: SkillId.make("00000000-0000-4000-8000-000000000a02"),
  name: "実装",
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
  ],
};

const LOADED = { team: TEAM, members: [ME, COLLEAGUE, CANDIDATE] };

type Props = Parameters<typeof HtmlScene.make<typeof TeamPage>>[1];

const PROPS: Props = {
  teamId: TEAM_ID,
  myUserId: ME.userId,
  ...IDLE_TEAM_PAGE,
  canManage: true,
  team: {
    _tag: "Shown",
    request: 1,
    data: AsyncData.Success({ data: LOADED }),
  },
  teamsHref: "/teams-from-application",
};

const REFRESHING: Props["team"] = {
  _tag: "Refreshing",
  request: 2,
  data: AsyncData.Refreshing({ data: LOADED }),
};

const submitting = (sent: Mutation.Sent) =>
  Mutation.Model.Submitting({
    sent,
    restoredOnCancel: Mutation.Model.Idle(),
  });

const ADDING_SKILL: Props["mutations"] = {
  ...IDLE_TEAM_PAGE.mutations,
  AddSkill: submitting(
    Mutation.Sent.AddSkill({ teamId: TEAM_ID, name: "テスト" }),
  ),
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

const nth = (locator: Locator.Locator, index: number) =>
  Locator.make(`${locator.description} #${index}`, (root) =>
    locator.all(root).slice(index, index + 1),
  );

const skillNameInput = HtmlLocator.label("スキル名");
const teamNameInput = HtmlLocator.label("チーム名");
const assigneeSelect = HtmlLocator.label("割り当てるメンバー");
const designLevelSelect = HtmlLocator.label(`${DESIGN.name} のレベル`);
const button = (name: string) => HtmlLocator.role("button", { name });
const addSkillButton = button("スキルを足す");
const assignButton = button("割り当てる");
const renameButton = button("名前を変える");
const deleteTeamButton = button("チームを削除");
const saveButton = button("保存");
const removeDesignButton = button(`${DESIGN.name} を削除`);
const unassignColleagueButton = button(`${COLLEAGUE.name} を外す`);
const myRow = nth(Locator.inside(Locator.tag("tbody"), Locator.tag("tr")), 0);

const MANAGEMENT_BUTTONS = [
  removeDesignButton,
  unassignColleagueButton,
  addSkillButton,
  assignButton,
  renameButton,
  deleteTeamButton,
];

const MANAGEMENT_FORMS = [
  { field: skillNameInput, submitButton: addSkillButton },
  { field: assigneeSelect, submitButton: assignButton },
  { field: teamNameInput, submitButton: renameButton },
];

describe("チームの管理", () => {
  it("管理者でなければ、スキルと割り当てたメンバーの一覧だけを描き、管理の部品を描かない", () =>
    inScene({ canManage: false }, (s) =>
      s
        .expect(HtmlLocator.role("heading", { name: "スキル" }))
        .toExist()
        .expect(Locator.text(DESIGN.name))
        .toExist()
        .expect(HtmlLocator.role("heading", { name: "割り当てたメンバー" }))
        .toExist()
        .expect(skillNameInput)
        .toBeAbsent()
        .expect(removeDesignButton)
        .toBeAbsent()
        .expect(unassignColleagueButton)
        .toBeAbsent()
        .expect(teamNameInput)
        .toBeAbsent()
        .expect(deleteTeamButton)
        .toBeAbsent(),
    ));

  it("管理者には、削除と外すの button、スキルを足す form、先頭の候補を選んだ割り当ての select、チーム名の form を描く", () =>
    inScene({}, (s) =>
      s
        .expect(removeDesignButton)
        .toHaveText("削除")
        .expect(unassignColleagueButton)
        .toHaveText("外す")
        .expect(skillNameInput)
        .toHaveValue("")
        .expect(addSkillButton)
        .toExist()
        .expect(assigneeSelect)
        .toHaveValue(CANDIDATE.userId)
        .expect(teamNameInput)
        .toHaveValue(TEAM.name)
        .expect(deleteTeamButton)
        .toExist(),
    ));

  it("スキルを足すと、応答を待つ間は「スキルを足す」を無効にし、他の更新と保存は有効のまま", async () => {
    await inScene({}, (s) =>
      s
        .type(skillNameInput, "テスト")
        .submit(skillNameInput)
        .emitted(
          TeamPageEvents.Submitted({
            sent: Mutation.Sent.AddSkill({ teamId: TEAM_ID, name: "テスト" }),
          }),
        ),
    );
    await inScene({ mutations: ADDING_SKILL }, (s) =>
      s
        .expect(skillNameInput)
        .toHaveValue("テスト")
        .expect(addSkillButton)
        .toHaveAttribute("aria-disabled", "true")
        .expect(renameButton)
        .toHaveAttribute("aria-disabled", false)
        .expect(saveButton)
        .toHaveAttribute("aria-disabled", false),
    );
    await inScene(
      {
        mutations: {
          ...IDLE_TEAM_PAGE.mutations,
          AddSkill: Mutation.Model.Rejected({
            message: "同じ名前がすでにあります",
          }),
        },
      },
      (s) =>
        s
          .type(skillNameInput, "テスト")
          .expect(HtmlLocator.role("alert"))
          .toHaveText("同じ名前がすでにあります")
          .expect(skillNameInput)
          .toHaveValue("テスト"),
    );
  });

  it("チームの取り直しの間は管理の button を無効にし、form を送っても更新を出さず、保存は有効のまま", () =>
    inScene({ team: REFRESHING }, (s) => {
      for (const managementButton of MANAGEMENT_BUTTONS) {
        s.expect(managementButton).toHaveAttribute("aria-disabled", "true");
      }
      s.expect(saveButton).toHaveAttribute("aria-disabled", false);
      for (const { field } of MANAGEMENT_FORMS) {
        s.submit(field).expectIgnored();
      }
    }));

  it("「チームを削除」は確認の文言を持つ削除を出す", async () => {
    const sent = Mutation.Sent.DeleteTeam({
      teamId: TEAM_ID,
      confirmation: `「${TEAM.name}」を削除します。スキル・割り当て・記入したレベルも消え、元に戻せません。`,
    });

    await inScene({}, (s) =>
      s
        .click(deleteTeamButton)
        .emitted(TeamPageEvents.Submitted({ sent }))
        .expect(deleteTeamButton)
        .toHaveAttribute("aria-disabled", false),
    );
    await inScene(
      {
        mutations: {
          ...IDLE_TEAM_PAGE.mutations,
          DeleteTeam: submitting(sent),
        },
      },
      (s) =>
        s.expect(deleteTeamButton).toHaveAttribute("aria-disabled", "true"),
    );
  });

  it("チームの取り直しの間の送信は、何も変えず、更新も出さない", () =>
    inScene({ team: REFRESHING }, (s) =>
      s
        .type(skillNameInput, "テスト")
        .submit(skillNameInput)
        .expectIgnored()
        .expect(skillNameInput)
        .toHaveValue("テスト")
        .expect(HtmlLocator.role("alert"))
        .toBeAbsent()
        .expect(addSkillButton)
        .toHaveAttribute("aria-disabled", "true"),
    ));

  it("チームの取り直しの間に form で Enter を押しても、document の読み込みを起こす既定の動作を止め、何も application に渡さない", () =>
    inScene({ team: REFRESHING }, (s) => {
      for (const { field, submitButton } of MANAGEMENT_FORMS) {
        s.submit(field).expectDefaultPrevented().expectIgnored();
        s.click(submitButton).expectDefaultPrevented().expectIgnored();
      }
    }));

  it("管理の更新の送信中は保存中ではなく、保存の値で星取表を描く判定は保存だけを見る", () =>
    inScene({ mutations: ADDING_SKILL }, (s) =>
      s
        .change(designLevelSelect, "3")
        .expect(saveButton)
        .toHaveAttribute("aria-disabled", false)
        .expect(myRow)
        .toHaveText(`${ME.name}○一人でできる—未記入`),
    ));
});

describe("名前の下書き", () => {
  it("送信した時に、書いた時のチームの名前が今の名前と同じ下書きを送る", () =>
    inScene({}, (s) =>
      s
        .type(teamNameInput, "営業")
        .submit(teamNameInput)
        .emitted(
          TeamPageEvents.Submitted({
            sent: Mutation.Sent.RenameTeam({ teamId: TEAM_ID, name: "営業" }),
          }),
        ),
    ));
});
