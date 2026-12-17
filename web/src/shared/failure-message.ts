import { Cause, Option } from "effect";
import { NAME_MAX_LENGTH } from "../../../db/column-values";
import type {
  OperationFailure,
  SessionChanged,
  SessionUnverified,
  Unauthenticated,
} from "../../../src/spa-contract";

type MessagedFailure = OperationFailure | SessionUnverified;

type ShownFailure = MessagedFailure | Unauthenticated | SessionChanged;

const FAILURE_MESSAGES: {
  readonly [Tag in MessagedFailure["_tag"]]: string;
} = {
  NotManager: "管理者だけが操作できます",
  TeamNotFound: "チームが見つかりません",
  SkillNotFound: "スキルが見つかりません",
  NotCompanyMember: "事業所のメンバーではありません",
  InvalidName: `名前は 1〜${NAME_MAX_LENGTH} 文字で入力してください`,
  DuplicateName: "同じ名前がすでにあります",
  NotAssigned: "チームに割り当てられた人だけが記入できます",
  InvalidLevel: "レベルの値が正しくありません",
  SessionUnverified:
    "ログインの状態を確かめられませんでした。時間をおいてもう一度お試しください",
};

export const failureMessageOf = (
  cause: Cause.Cause<ShownFailure>,
  fallbackMessage: string,
): string => {
  const messagesByTag: { readonly [tag: string]: string | undefined } =
    FAILURE_MESSAGES;
  return Option.match(Cause.findErrorOption(cause), {
    onNone: () => fallbackMessage,
    onSome: (failure) => messagesByTag[failure._tag] ?? fallbackMessage,
  });
};
