import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import type { Me } from "../../../../src/spa-contract";
import { takingEarlyFetches } from "../../shared/early-fetch";
import { type FlaggedStart, startFlagged } from "../application-start";

const ME_URL = "http://app.example/api/me";
const ME = { userId: "u_1", name: "山田", canManage: true };

afterEach(() => {
  vi.unstubAllGlobals();
});

const stubEarlyFetches = (
  earlyFetches: Map<string, Promise<Response>> | undefined,
) => {
  vi.stubGlobal("taimeiEarlyFetches", earlyFetches);
};

const stubFetch = (respond: () => Promise<Response>) => {
  const fetch = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
    respond(),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

const DASHBOARD: FlaggedStart = {
  flag: "effect_ui_dashboard",
  preloadShared: async () => {},
  released: async () => "effect/ui",
  unreleased: async () => "Foldkit",
};

const released = (effect_ui_dashboard: unknown) =>
  Response.json({ ...ME, releasedFeatures: { effect_ui_dashboard } });

describe("入口が flag を持つ application を起動する時", () => {
  it.each<[string, () => Promise<Response>, string]>([
    ["flag が true の応答", async () => released(true), "effect/ui"],
    ["flag が false の応答", async () => released(false), "Foldkit"],
    ["flag が真偽でない応答", async () => released("true"), "Foldkit"],
    [
      "flag の欄が無い応答 (flag を登録する前の版の server)",
      async () => Response.json({ ...ME, releasedFeatures: {} }),
      "Foldkit",
    ],
    [
      "releasedFeatures の欄が無い応答",
      async () => Response.json(ME),
      "Foldkit",
    ],
    [
      "未ログインの 401",
      async () => Response.json({ _tag: "Unauthenticated" }, { status: 401 }),
      "Foldkit",
    ],
    [
      "JSON でない 500",
      async () => new Response("Internal Server Error", { status: 500 }),
      "Foldkit",
    ],
    ["null の応答", async () => Response.json(null), "Foldkit"],
    [
      "取得の失敗",
      () => Promise.reject(new TypeError("Failed to fetch")),
      "Foldkit",
    ],
  ])("/api/me の先取りが%sの時の実装", async (_, respond, started) => {
    const fetch = stubFetch(async () => released(true));
    stubEarlyFetches(new Map([["/api/me", respond()]]));

    expect(await startFlagged(DASHBOARD)).toBe(started);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("/api/me の先取りが無い document (/dashboard/) では、入口が 1 回だけ取り、起動した画面はその応答を読める", async () => {
    const fetch = stubFetch(async () => released(true));
    stubEarlyFetches(undefined);

    expect(await startFlagged(DASHBOARD)).toBe("effect/ui");
    const readByApplication = await takingEarlyFetches(fetch)(ME_URL);

    expect(await readByApplication.json()).toMatchObject(ME);
    expect(fetch.mock.calls).toEqual([["/api/me"]]);
  });

  it("入口が /api/me を取れなかった時は、起動した画面も同じ失敗を受ける (取り直さない)", async () => {
    const failure = new TypeError("Failed to fetch");
    const fetch = stubFetch(() => Promise.reject(failure));
    stubEarlyFetches(undefined);

    expect(await startFlagged(DASHBOARD)).toBe("Foldkit");
    await expect(takingEarlyFetches(fetch)(ME_URL)).rejects.toBe(failure);

    expect(fetch).toHaveBeenCalledOnce();
  });

  it("/api/me を待つ間に、どちらの画面も使う JS を読み始め、読めなくても起動する", async () => {
    const heldMe = Promise.withResolvers<Response>();
    const preloadShared = vi.fn(() => Promise.reject(new Error("読めない")));
    stubEarlyFetches(new Map([["/api/me", heldMe.promise]]));

    const started = startFlagged({ ...DASHBOARD, preloadShared });

    expect(preloadShared).toHaveBeenCalledOnce();
    heldMe.resolve(released(true));
    expect(await started).toBe("effect/ui");
  });

  it("起動の失敗は、入口に届く", async () => {
    const failure = new Error("起動できない");
    stubEarlyFetches(new Map([["/api/me", Promise.resolve(released(true))]]));

    await expect(
      startFlagged({
        ...DASHBOARD,
        released: () => Promise.reject(failure),
      }),
    ).rejects.toBe(failure);
  });
});

describe("公開中の機能の型", () => {
  it("registry に無い flag の名前は、入口の表に書くと型検査で落ちる", () => {
    const start: FlaggedStart = {
      ...DASHBOARD,
      // @ts-expect-error 登録していない名前
      flag: "effect_ui_dashbord",
    };

    expect(start.flag).not.toBe(DASHBOARD.flag);
  });

  it("releasedFeatures は欄が無いことがあり、欠けた時を決めずに読むと型検査で落ちる", () => {
    const me: Me = ME;

    // @ts-expect-error 欄が無い時を決めていない
    expect(() => me.releasedFeatures.effect_ui_dashboard).toThrow(TypeError);
    expectTypeOf(me.releasedFeatures?.effect_ui_dashboard).toEqualTypeOf<
      boolean | undefined
    >();
  });
});
