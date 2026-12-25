import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { describe, it } from "vitest";
import { SkillId, TeamId } from "../../../../db/ids";
import type {
  SkillLevel,
  TeamPage as Team,
} from "../../../../src/spa-contract";
import { runScoped } from "../../shared/__tests__/effect-ui-runners";
import * as AsyncData from "../async-data";
import * as Mutation from "../mutation";
import { TeamPage, TeamPageEvents } from "../pages/Team";
import { IDLE_TEAM_PAGE } from "./idle-team-page";

const TEAM_ID = TeamId.make("00000000-0000-4000-8000-0000000000aa");
const ME = { userId: "u_1", name: "山田 花子" };
const DESIGN = {
  id: SkillId.make("00000000-0000-4000-8000-000000000a01"),
  name: "設計",
};
const BUILD = {
  id: SkillId.make("00000000-0000-4000-8000-000000000a02"),
  name: "実装",
};

const teamWithMyDesignAt = (level: SkillLevel["level"]): Team => ({
  team: {
    id: TEAM_ID,
    name: "開発",
    skills: [DESIGN, BUILD],
    assignedUserIds: [ME.userId],
    levels: [
      { userId: ME.userId, skillId: DESIGN.id, level, wantsToLearn: false },
    ],
  },
  members: [ME],
});

const ENTRIES = [
  { skillId: DESIGN.id, level: 3 as const, wantsToLearn: false },
  { skillId: BUILD.id, level: 0 as const, wantsToLearn: true },
];

const SAVE = Mutation.Sent.SaveMyLevels({
  teamId: TEAM_ID,
  myUserId: ME.userId,
  entries: ENTRIES,
});

const submitted = TeamPageEvents.Submitted({ sent: SAVE });

const saving = Mutation.Model.Submitting({
  sent: SAVE,
  restoredOnCancel: Mutation.Model.Idle(),
});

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
  team: shown(teamWithMyDesignAt(2)),
  teamsHref: "/teams-from-application",
};

const inScene = (check: (s: HtmlScene.Steps<typeof TeamPage>) => unknown) =>
  runScoped(
    Effect.map(HtmlScene.make(TeamPage, PROPS), (s) => {
      check(s);
    }),
  );

const savingAs =
  (next: Mutation.Model) =>
  (props: Props): Props => ({
    ...props,
    mutations: { ...props.mutations, SaveMyLevels: next },
  });

const myRow = Locator.inside(Locator.tag("tbody"), Locator.tag("tr"));
const alert = HtmlLocator.role("alert");
const saveButton = HtmlLocator.role("button", { name: "保存" });
const designLevel = HtmlLocator.label(`${DESIGN.name} のレベル`);
const designWantsToLearn = HtmlLocator.label(`${DESIGN.name} を学びたい`);
const buildLevel = HtmlLocator.label(`${BUILD.name} のレベル`);
const buildWantsToLearn = HtmlLocator.label(`${BUILD.name} を学びたい`);

const filled = (s: HtmlScene.Steps<typeof TeamPage>) =>
  s.change(designLevel, "3").click(buildWantsToLearn);

describe("自分のレベルの記入", () => {
  it("下書きの無い、未送信の状態で始まる", () =>
    inScene((s) =>
      s
        .expect(designLevel)
        .toHaveValue("2")
        .expect(buildLevel)
        .toHaveValue("")
        .expect(designWantsToLearn)
        .toBeChecked(false)
        .expect(buildWantsToLearn)
        .toBeChecked(false)
        .expect(saveButton)
        .toHaveAttribute("aria-disabled", false)
        .expect(alert)
        .toBeAbsent(),
    ));

  it("選んだレベルと学びたいの toggle を、スキルごとの下書きに入れる", () =>
    inScene((s) =>
      filled(s)
        .expect(designLevel)
        .toHaveValue("3")
        .expect(buildWantsToLearn)
        .toBeChecked()
        .expect(buildLevel)
        .toHaveValue("")
        .expect(designWantsToLearn)
        .toBeChecked(false),
    ));
});

describe("自分のレベルの保存", () => {
  it("送信すると送信中になり、保存中の値を持ち、送った値の保存を出す", () =>
    inScene((s) =>
      filled(s)
        .submit(saveButton)
        .emitted(submitted)
        .props(savingAs(saving))
        .expect(saveButton)
        .toHaveAttribute("aria-disabled", "true")
        .expect(myRow)
        .toHaveText(`${ME.name}◎教えられる学未経験、学びたい`)
        .expect(designLevel)
        .toHaveValue("3"),
    ));

  it("保存が成功した後に自分のレベルが別の値へ変わっても、選んだ値を出したままにする", () =>
    inScene((s) =>
      filled(s)
        .submit(saveButton)
        .emitted(submitted)
        .props(savingAs(saving))
        .props(savingAs(Mutation.init()))
        .props((props) => ({ ...props, team: shown(teamWithMyDesignAt(1)) }))
        .expect(saveButton)
        .toHaveAttribute("aria-disabled", false)
        .expect(myRow)
        .toHaveText(/△/)
        .expect(designLevel)
        .toHaveValue("3")
        .expect(buildWantsToLearn)
        .toBeChecked(),
    ));

  it("失敗すると、失敗の文言を表示に渡し、下書きを残し、application には何も渡さない", () =>
    inScene((s) =>
      filled(s)
        .submit(saveButton)
        .emitted(submitted)
        .props(savingAs(saving))
        .props(
          savingAs(
            Mutation.Model.Rejected({
              message: "チームに割り当てられた人だけが記入できます",
            }),
          ),
        )
        .expect(alert)
        .toHaveText("チームに割り当てられた人だけが記入できます")
        .expect(saveButton)
        .toHaveAttribute("aria-disabled", false)
        .expect(designLevel)
        .toHaveValue("3")
        .expect(buildWantsToLearn)
        .toBeChecked(),
    ));
});
