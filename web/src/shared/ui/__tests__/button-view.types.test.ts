import { UiSchema } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Menu } from "lucide";
import { expect, test } from "vitest";
import { Submission } from "../../submission";
import { buttonView } from "../button-view";

const Message = UiSchema.TaggedEnum({ ClickedRemove: {} });
type Message = typeof Message.Type;

const idleSaveButton = {
  look: "primarySmall",
  label: "保存",
  submission: Submission.Idle(),
  isBlocked: false,
} as const;

const clickButtonWithoutOnClick = (h: Html.H<Message>) =>
  // @ts-expect-error type が button の button は、押した時の Message を必ず受け取る
  buttonView(h, { ...idleSaveButton, type: "button" });

const submitButtonWithOnClick = (h: Html.H<Message>) =>
  buttonView(h, {
    ...idleSaveButton,
    type: "submit",
    // @ts-expect-error type が submit の button は form の送信だけを流し、click の Message を持てない
    onClick: Message.ClickedRemove(),
  });

const buttonWithoutSubmission = (h: Html.H<Message>) =>
  // @ts-expect-error 送信の button は、送信中かどうか (submission) を必ず受け取る
  buttonView(h, {
    look: "primarySmall",
    type: "submit",
    label: "保存",
    isBlocked: false,
  });

const buttonWithoutIsBlocked = (h: Html.H<Message>) =>
  // @ts-expect-error 送信の button は、止められているかどうか (isBlocked) を必ず受け取る
  buttonView(h, {
    look: "primarySmall",
    type: "submit",
    label: "保存",
    submission: Submission.Idle(),
  });

const iconButtonWithSubmission = (h: Html.H<Message>) =>
  buttonView(h, {
    look: "ghostIconBelowMd",
    label: "メニュー",
    icon: Menu,
    onClick: Message.ClickedRemove(),
    // @ts-expect-error 無効にならない look (LP のメニュー) は submission を受け取れない
    submission: Submission.Idle(),
  });

const submitButton = (h: Html.H<Message>) =>
  buttonView(h, { ...idleSaveButton, type: "submit" });

const clickButton = (h: Html.H<Message>) =>
  buttonView(h, {
    ...idleSaveButton,
    type: "button",
    onClick: Message.ClickedRemove(),
  });

const completedNodeWithClass = (h: Html.H<Message>) =>
  // @ts-expect-error 部品は完成した node を返すので、呼び手は class を足せない
  submitButton(h).class("mt-2");

test("button の部品は、送信中の扱いと、type に合う click の有無を config の型で決めさせる (typecheck で検査する)", () => {
  expect([
    clickButtonWithoutOnClick,
    submitButtonWithOnClick,
    buttonWithoutSubmission,
    buttonWithoutIsBlocked,
    iconButtonWithSubmission,
    submitButton,
    clickButton,
    completedNodeWithClass,
  ]).toHaveLength(8);
});
