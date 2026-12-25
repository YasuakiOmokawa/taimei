import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { privacyFacts } from "../facts";

export const PRIVACY_TITLE = "プライバシーポリシー";

const STORAGE_LOCATIONS: ReadonlyArray<string> = [
  `データベース (taimei): Neon (${privacyFacts.databaseRegion})`,
  `データベース (認証): Neon (${privacyFacts.authDatabaseRegion})`,
  "アプリ: Cloudflare",
  "認証: Cloudflare",
  "メールの送信: Resend",
  "エラーの記録: Sentry (米国)。入力した内容は送らない",
];

const sectionView = <M>(
  h: Html.H<M>,
  heading: string,
  content: View.Content<M, never>,
) =>
  h.section
    .class("space-y-2")
    .children(h.h2.class("text-lg font-medium").children(heading), content);

export const privacyView = <M>(h: Html.H<M>) =>
  h.main
    .class("mx-auto max-w-3xl space-y-8 px-4 py-12")
    .children(
      h.h1.class("font-lusitana text-2xl md:text-3xl").children(PRIVACY_TITLE),
      sectionView(
        h,
        "預かる情報",
        h.p.children(
          "認証 (taimei-auth) は、名前・メールアドレスと、所属する事業所での役割を預かります。taimei は事業所ごとに、チーム・スキル・チームへの割り当てと、各メンバーが自分について記入したレベルと学びたいを預かります。",
        ),
      ),
      sectionView(
        h,
        "使い道",
        h.p.children(
          "星取表と、チームとしての集計 (偏り、スキルごとの学びたいの人数) の表示だけに使います。レベルと学びたいを、人の評価・ランキング・エクスポートに使いません。人ごとの合計も作りません。",
        ),
      ),
      sectionView(
        h,
        "見える人",
        h.p.children(
          "星取表を見られるのは、同じ事業所の管理者 (OWNER・ADMIN) と、そのチームに割り当てられたメンバーです。レベルと学びたいを書けるのは本人だけで、管理者も他人の行を書き換えられません。ほかの事業所からは見えません。",
        ),
      ),
      sectionView(
        h,
        "保存場所",
        h.ul
          .class("list-disc space-y-1 pl-6")
          .children(
            STORAGE_LOCATIONS.map((location) =>
              h.li.key(location).children(location),
            ),
          ),
      ),
      sectionView(
        h,
        "消す時期",
        h.p.children(
          `除名・退会・事業所の削除の後、1 時間ごとの処理で、taimei にあるその人・その事業所のデータを物理削除します (通常は数時間以内)。データベースの復元用の履歴には、消した後も ${privacyFacts.backupRetention}残ります。チーム・スキル・割り当てを消した時は、そこに記入したレベルと学びたいもすぐに消えます。`,
        ),
      ),
      sectionView(h, "問い合わせ先", h.p.children(privacyFacts.contact)),
    );
