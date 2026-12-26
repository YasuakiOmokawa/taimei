import { Effect, Layer, Logger } from "effect";
import { TestClock } from "effect/testing";
import { Router } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { afterEach, expect, it, vi } from "vitest";
import { screenOf, watchScreen } from "../../shared/__tests__/screen";
import { PublicApp, publicAppProps } from "../public/main";
import { PublicRoute } from "../public/route";

afterEach(() => {
  vi.unstubAllGlobals();
});

const openPublic = Effect.gen(function* () {
  vi.stubGlobal("fetch", () => {
    throw new Error("公開ページは通信しない");
  });
  yield* TestClock.setTime(Date.UTC(2031, 5, 15, 12));
  const play = yield* HtmlPlay.make(PublicApp, publicAppProps);
  const { navigate } = yield* Router.Router;
  yield* TestHost.settle;
  const { root } = play;
  const link = (name: string) => HtmlLocator.role("link", { name });
  return {
    ...watchScreen(() => screenOf(root.container)),
    title: () => root.head().title,
    toggleMenu: play.click(HtmlLocator.role("button", { name: "メニュー" })),
    press: (name: string) => play.click(link(name)),
    pressWith: (name: string, modifier: string) =>
      play
        .fire(link(name), "click", { [modifier]: true })
        .pipe(Effect.andThen(play.expectIgnored())),
    pressSignInOfMenu: play.click({
      ...link("ログイン"),
      all: (tree) => link("ログイン").all(tree).slice(-1),
    }),
    go: (path: string) => Effect.andThen(navigate(path), TestHost.settle),
  };
});

const opening = (
  url: string,
  steps: (
    page: Effect.Success<typeof openPublic>,
  ) => Generator<Effect.Effect<unknown, unknown, TestHost.TestHost>, void>,
) =>
  Effect.runPromise(
    openPublic.pipe(
      Effect.flatMap((page) => Effect.gen(() => steps(page))),
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(
          Router.memory({ routes: PublicRoute, url }),
          Logger.layer([]),
        ).pipe(
          Layer.provideMerge(TestHost.layer()),
          Layer.provideMerge(TestClock.layer()),
        ),
      ),
    ),
  );

it("LP は、document を離れる link に印を付けて出し、footer に今年の年を入れる", () =>
  opening("/", function* (page) {
    page.shows(`
      [![myservicelogo](/icons/my-service-logo.png)](/)
      [ログイン](/auth)⇱
      ‹メニュー›
      # 心安らかな ソリューション
      それが Taimei
      [Taimei を試す](/auth)⇱
      ![ヒーローイメージ](/icons/hero-image.webp)
      ## Taimei でできること
      全人類待望のサービスです
      1
      ### 癒し
      忙しい現代人にやすらぎを。
      [詳細を見る](/service/1)⇱
      2
      ### 収入アップ
      フリーランスで年収1000万円。
      [詳細を見る](/service/2)⇱
      3
      ### 斧投げ
      物理的にマサカリを投げよう。
      [詳細を見る](/service/3)⇱
      [プライバシーポリシー](/privacy)
      © 2031 Taimei All rights reserved.
    `);
    expect(page.title()).toBe("Taimei");
  }));

it("メニューは button で開閉し、中のログインを押しても、別の画面へ移っても閉じる", () =>
  opening("/", function* (page) {
    yield* page.toggleMenu;
    page.sees("+ [ログイン](/auth)⇱");
    yield* page.toggleMenu;
    page.sees("- [ログイン](/auth)⇱");
    yield* page.toggleMenu;
    yield* page.pressSignInOfMenu;
    page.sees("");
    yield* page.toggleMenu;
    yield* page.go("/privacy");
    yield* page.go("/");
    page.sees("");
  }));

it("ロゴは、メニューを閉じて先頭へ戻す。新しいタブや窓で開く操作では何も変えない", () => {
  const scrollTo = vi.fn();
  vi.stubGlobal("window", { scrollTo });
  return opening("/", function* (page) {
    yield* page.toggleMenu;
    page.sees("+ [ログイン](/auth)⇱");
    for (const modifier of ["meta", "ctrl", "shift", "alt"]) {
      yield* page.pressWith("myservicelogo", modifier);
    }
    page.sees("");
    expect(scrollTo).not.toHaveBeenCalled();
    yield* page.press("myservicelogo");
    page.sees("- [ログイン](/auth)⇱");
    expect(scrollTo.mock.calls).toEqual([[{ top: 0, behavior: "instant" }]]);
  });
});

it("操作の途中で落ちると、ページの代わりに、再読み込みを促す文言を出す", () => {
  vi.stubGlobal("window", {
    scrollTo: () => {
      throw new Error("scroll できない");
    },
  });
  return opening("/", function* (page) {
    yield* page.press("myservicelogo");
    page.shows("⚠ 画面を表示できませんでした。再読み込みしてください");
  });
});

it("知らない path では Not Found を出し、/privacy へ移ると、本文と title を替える", () =>
  opening("/no-such-page", function* (page) {
    page.shows("Not Found");
    expect(page.title()).toBe("Taimei");
    yield* page.go("/privacy");
    page.shows(`
      # プライバシーポリシー
      ## 預かる情報
      認証 (taimei-auth) は、名前・メールアドレスと、所属する事業所での役割を預かります。taimei は事業所ごとに、チーム・スキル・チームへの割り当てと、各メンバーが自分について記入したレベルと学びたいを預かります。
      ## 使い道
      星取表と、チームとしての集計 (偏り、スキルごとの学びたいの人数) の表示だけに使います。レベルと学びたいを、人の評価・ランキング・エクスポートに使いません。人ごとの合計も作りません。
      ## 見える人
      星取表を見られるのは、同じ事業所の管理者 (OWNER・ADMIN) と、そのチームに割り当てられたメンバーです。レベルと学びたいを書けるのは本人だけで、管理者も他人の行を書き換えられません。ほかの事業所からは見えません。
      ## 保存場所
      - データベース (taimei): Neon (AWS アジア太平洋・シンガポール)
      - データベース (認証): Neon (AWS アジア太平洋・シンガポール)
      - アプリ: Cloudflare
      - 認証: Cloudflare
      - メールの送信: Resend
      - エラーの記録: Sentry (米国)。入力した内容は送らない
      ## 消す時期
      除名・退会・事業所の削除の後、1 時間ごとの処理で、taimei にあるその人・その事業所のデータを物理削除します (通常は数時間以内)。データベースの復元用の履歴には、消した後も 6 時間残ります。チーム・スキル・割り当てを消した時は、そこに記入したレベルと学びたいもすぐに消えます。
      ## 問い合わせ先
      support@taimei-code.com
    `);
    expect(page.title()).toBe("プライバシーポリシー");
  }));
