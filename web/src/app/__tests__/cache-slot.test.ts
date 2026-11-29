import { Option, Result } from "effect";
import { AsyncData } from "foldkit";
import { describe, expect, it } from "vitest";
import {
  type CacheSlot,
  empty,
  enter,
  outdate,
  prefetch,
  refetch,
  rewrite,
  settle,
  type Transition,
} from "../dashboard/cache-slot";

const SHOWN_VALUE = "前の値";

const slots: Readonly<Record<string, CacheSlot<string>>> = {
  未取得: empty(),
  取得中: { _tag: "Loading", request: 1, data: AsyncData.Loading() },
  先読み中: { _tag: "Prefetching", request: 1, data: AsyncData.Loading() },
  先読み済み: {
    _tag: "Prefetched",
    request: 1,
    data: { _tag: "Success", data: SHOWN_VALUE },
  },
  表示中: {
    _tag: "Shown",
    request: 1,
    data: { _tag: "Success", data: SHOWN_VALUE },
  },
  取り直し中: {
    _tag: "Refreshing",
    request: 1,
    data: { _tag: "Refreshing", data: SHOWN_VALUE },
  },
  取り直しが失敗: {
    _tag: "RefreshFailed",
    request: 1,
    data: { _tag: "Stale", error: "失敗", data: SHOWN_VALUE },
  },
  失敗: {
    _tag: "Failed",
    request: 1,
    data: { _tag: "Failure", error: "失敗" },
  },
  "古い (取得中)": {
    _tag: "Outdated",
    request: 1,
    data: AsyncData.Loading(),
  },
  "古い (値あり)": {
    _tag: "Outdated",
    request: 1,
    data: { _tag: "Success", data: SHOWN_VALUE },
  },
};

const events: Readonly<
  Record<string, (slot: CacheSlot<string>) => Transition<string>>
> = {
  入場: enter,
  hover: prefetch,
  成功: (slot) => settle(slot, 1, Result.succeed("届いた値")),
  失敗: (slot) => settle(slot, 1, Result.fail("届いた失敗")),
  古くする: outdate,
  取り直す: refetch,
  書き換える: (slot) => rewrite(slot, (value) => `${value}を書き換えた`),
};

const L = "取得する";
const S = "取得しない";

const expected: Readonly<
  Record<string, Readonly<Record<string, readonly [string, string]>>>
> = {
  未取得: {
    入場: ["Loading", L],
    hover: ["Prefetching", L],
    成功: ["Empty", S],
    失敗: ["Empty", S],
    古くする: ["Empty", S],
    取り直す: ["Loading", L],
    書き換える: ["Empty", S],
  },
  取得中: {
    入場: ["Loading", S],
    hover: ["Loading", S],
    成功: ["Shown", S],
    失敗: ["Failed", S],
    古くする: ["Outdated", S],
    取り直す: ["Loading", L],
    書き換える: ["Loading", L],
  },
  先読み中: {
    入場: ["Loading", S],
    hover: ["Prefetching", S],
    成功: ["Prefetched", S],
    失敗: ["Failed", S],
    古くする: ["Outdated", S],
    取り直す: ["Loading", L],
    書き換える: ["Prefetching", L],
  },
  先読み済み: {
    入場: ["Shown", S],
    hover: ["Prefetched", S],
    成功: ["Prefetched", S],
    失敗: ["Prefetched", S],
    古くする: ["Outdated", S],
    取り直す: ["Refreshing", L],
    書き換える: ["Prefetched", S],
  },
  表示中: {
    入場: ["Refreshing", L],
    hover: ["Shown", S],
    成功: ["Shown", S],
    失敗: ["Shown", S],
    古くする: ["Outdated", S],
    取り直す: ["Refreshing", L],
    書き換える: ["Shown", S],
  },
  取り直し中: {
    入場: ["Refreshing", S],
    hover: ["Refreshing", S],
    成功: ["Shown", S],
    失敗: ["RefreshFailed", S],
    古くする: ["Outdated", S],
    取り直す: ["Refreshing", L],
    書き換える: ["Refreshing", L],
  },
  取り直しが失敗: {
    入場: ["Refreshing", L],
    hover: ["RefreshFailed", S],
    成功: ["RefreshFailed", S],
    失敗: ["RefreshFailed", S],
    古くする: ["Outdated", S],
    取り直す: ["Refreshing", L],
    書き換える: ["RefreshFailed", S],
  },
  失敗: {
    入場: ["Loading", L],
    hover: ["Prefetching", L],
    成功: ["Failed", S],
    失敗: ["Failed", S],
    古くする: ["Failed", S],
    取り直す: ["Loading", L],
    書き換える: ["Failed", S],
  },
  "古い (取得中)": {
    入場: ["Loading", L],
    hover: ["Outdated", S],
    成功: ["Outdated", S],
    失敗: ["Failed", S],
    古くする: ["Outdated", S],
    取り直す: ["Loading", L],
    書き換える: ["Outdated", L],
  },
  "古い (値あり)": {
    入場: ["Loading", L],
    hover: ["Outdated", S],
    成功: ["Outdated", S],
    失敗: ["Outdated", S],
    古くする: ["Outdated", S],
    取り直す: ["Refreshing", L],
    書き換える: ["Outdated", S],
  },
};

const cases = Object.entries(expected).flatMap(([state, byEvent]) =>
  Object.entries(byEvent).map(
    ([event, [nextTag, load]]) => [state, event, nextTag, load] as const,
  ),
);

describe("cache の slot の遷移", () => {
  it.each(cases)(
    "%s の slot に%sを渡すと %s になり、%s",
    (state, event, nextTag, load) => {
      const slot = slots[state];
      const step = events[event];
      if (slot === undefined || step === undefined) {
        throw new Error(`${state} か ${event} が表に無い`);
      }

      const { slot: next, load: request } = step(slot);

      expect({ tag: next._tag, load: Option.isSome(request) }).toEqual({
        tag: nextTag,
        load: load === L,
      });
    },
  );

  it("取得を送る遷移は、前の番号より 1 大きい番号で送り、その番号を持つ", () => {
    const { slot, load } = enter({
      _tag: "Shown",
      request: 7,
      data: { _tag: "Success", data: SHOWN_VALUE },
    });

    expect({ request: slot.request, load }).toEqual({
      request: 8,
      load: Option.some(8),
    });
  });

  it("番号の違う応答は、取得中の slot でも捨てる", () => {
    const loading = slots.取得中;
    if (loading === undefined) {
      throw new Error("取得中が表に無い");
    }

    expect(settle(loading, 2, Result.succeed("後の値")).slot).toBe(loading);
  });

  it("取り直しが失敗すると、前の値と失敗の文言を持つ", () => {
    const refreshing = slots.取り直し中;
    if (refreshing === undefined) {
      throw new Error("取り直し中が表に無い");
    }

    expect(settle(refreshing, 1, Result.fail("届いた失敗")).slot.data).toEqual({
      _tag: "Stale",
      error: "届いた失敗",
      data: SHOWN_VALUE,
    });
  });
});

describe("cache の slot に書けない組", () => {
  it("先読み済みは、値の無い data も、取り直し中や取り直しの失敗の data も持てない", () => {
    // @ts-expect-error 先読み済みは届いた値 (Success) だけを持つ
    const withoutValue: CacheSlot<string> = {
      _tag: "Prefetched",
      request: 1,
      data: AsyncData.Idle(),
    };
    // @ts-expect-error 取り直し中は先読み済みにならない
    const whileRefreshing: CacheSlot<string> = {
      _tag: "Prefetched",
      request: 1,
      data: { _tag: "Refreshing", data: SHOWN_VALUE },
    };
    const afterRefreshFailed: CacheSlot<string> = {
      _tag: "Prefetched",
      request: 1,
      // @ts-expect-error 取り直しの失敗は先読み済みにならない
      data: { _tag: "Stale", error: "失敗", data: SHOWN_VALUE },
    };
    expect([withoutValue, whileRefreshing, afterRefreshFailed]).toHaveLength(3);
  });
});
