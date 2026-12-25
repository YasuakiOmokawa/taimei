import type { Html } from "effect/ui/html";
import type { MemberList } from "../../../../src/spa-contract";
import { newTabButtonLinkView } from "../../shared/ui/button-view";
import {
  cardLoadingView,
  cardMessageView,
  cardView,
} from "../../shared/ui/card-view";
import * as AsyncData from "../async-data";

type Member = MemberList["members"][number];

const ROLE_LABEL_OF_TAIMEI_AUTH: Record<Member["role"], string> = {
  OWNER: "オーナー",
  ADMIN: "管理者",
  MEMBER: "メンバー",
};

const INVITE_PATH = "/auth/account/members";

const memberRowView = <M>(h: Html.H<M>, { name, email, role }: Member) =>
  h.tr
    .key(email)
    .children(
      h.td.class("px-6 py-4 font-medium").children(name),
      h.td.class("py-4 text-muted-foreground").children(email),
      h.td.class("px-6 py-4").children(ROLE_LABEL_OF_TAIMEI_AUTH[role]),
    );

const memberTableView = <M>(h: Html.H<M>, members: ReadonlyArray<Member>) => {
  const columnHeaderView = (label: string, className: string) =>
    h.th.attr("scope", "col").class(className).children(label);
  return h.div
    .class("overflow-x-auto")
    .children(
      h.table
        .class("w-full whitespace-nowrap text-sm")
        .children(
          h.thead
            .class("border-b text-left text-muted-foreground")
            .children(
              h.tr.children(
                columnHeaderView("名前", "px-6 py-3 font-medium"),
                columnHeaderView("メールアドレス", "py-3 font-medium"),
                columnHeaderView("役割", "px-6 py-3 font-medium"),
              ),
            ),
          h.tbody
            .class("divide-y")
            .children(members.map((member) => memberRowView(h, member))),
        ),
    );
};

export const membersView = <M>(
  h: Html.H<M>,
  memberList: AsyncData.AsyncData<MemberList, string>,
) =>
  h.div.class("space-y-6").children(
    h.div
      .class("flex flex-wrap items-end justify-between gap-4")
      .children(
        h.div
          .class("space-y-1")
          .children(
            h.h1.class("text-2xl font-semibold").children("メンバー"),
            h.p
              .class("text-sm text-muted-foreground")
              .children(
                "事業所に所属している人です。チームへの割り当てはチームの画面で行います",
              ),
          ),
        newTabButtonLinkView(h, { label: "メンバーを招待", href: INVITE_PATH }),
      ),
    cardView(
      h,
      AsyncData.matchData(memberList, {
        onEmpty: () => cardLoadingView(h),
        onFailure: (failureMessage) => cardMessageView(h, failureMessage),
        onData: ({ members }) => memberTableView(h, members),
      }),
    ),
  );
