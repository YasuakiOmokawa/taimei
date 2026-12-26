import { Result } from "effect";
import { expect, it } from "vitest";
import {
  type CacheSlot,
  enter,
  outdate,
  prefetch,
  refetch,
  rewrite,
  settle,
} from "../cache-slot";

const REQUEST = 7;

const SLOTS: Readonly<Record<string, CacheSlot<string>>> = {
  空: { _tag: "Empty", request: REQUEST },
  失敗: { _tag: "Failed", request: REQUEST, error: "文言" },
  取得中: { _tag: "Loading", request: REQUEST, onEnter: "refresh" },
  先に取得中: { _tag: "Loading", request: REQUEST, onEnter: "keep" },
  古い取得中: { _tag: "Loading", request: REQUEST, onEnter: "reload" },
  取り直し中: {
    _tag: "Refreshing",
    request: REQUEST,
    onEnter: "refresh",
    value: "値",
  },
  古い取り直し中: {
    _tag: "Refreshing",
    request: REQUEST,
    onEnter: "reload",
    value: "値",
  },
  値: { _tag: "Loaded", request: REQUEST, onEnter: "refresh", value: "値" },
  先に取得した値: {
    _tag: "Loaded",
    request: REQUEST,
    onEnter: "keep",
    value: "値",
  },
  古い値: { _tag: "Loaded", request: REQUEST, onEnter: "reload", value: "値" },
};

const EVENTS: Readonly<
  Record<string, (slot: CacheSlot<string>) => CacheSlot<string>>
> = {
  入る: enter,
  乗せる: prefetch,
  成功: (slot) => settle(slot, REQUEST, Result.succeed("値")),
  失敗: (slot) => settle(slot, REQUEST, Result.fail("文言")),
  前の応答: (slot) => settle(slot, REQUEST - 1, Result.succeed("前の値")),
  古くする: outdate,
  取り直す: refetch,
  書き換える: (slot) => rewrite(slot, (value) => `${value}`),
};

const TABLE = `
  今             入る        乗せる      成功           失敗   前の応答       古くする       取り直す    書き換える
  空             取得中+     先に取得中+ 空             空     空             空             取得中+     空
  失敗           取得中+     先に取得中+ 失敗           失敗   失敗           失敗           取得中+     失敗
  取得中         取得中      取得中      値             失敗   取得中         古い取得中     取得中+     取得中+
  先に取得中     取得中      先に取得中  先に取得した値 失敗   先に取得中     古い取得中     取得中+     先に取得中+
  古い取得中     取得中+     古い取得中  古い値         失敗   古い取得中     古い取得中     古い取得中  古い取得中+
  取り直し中     取り直し中  取り直し中  値             値     取り直し中     古い取り直し中 取り直し中+ 取り直し中+
  古い取り直し中 取得中+     古い取り直し中 古い値      古い値 古い取り直し中 古い取り直し中 古い取り直し中 古い取り直し中+
  値             取り直し中+ 値          値             値     値             古い値         取り直し中+ 値
  先に取得した値 値          先に取得した値 先に取得した値 先に取得した値 先に取得した値 古い値 取り直し中+ 先に取得した値
  古い値         取得中+     古い値      古い値         古い値 古い値         古い値         古い値      古い値
`;

const nameOf = (slot: CacheSlot<string>) => {
  const expected = JSON.stringify({ ...slot, request: REQUEST });
  const name = Object.entries(SLOTS).find(
    ([, known]) => JSON.stringify(known) === expected,
  )?.[0];
  return `${name}${"+".repeat(slot.request - REQUEST)}`;
};

const [[, ...events] = [], ...rows] = TABLE.trim()
  .split("\n")
  .map((row) => row.trim().split(/\s+/));

it.each(rows)(
  "%s の次の状態 (+ は、番号を 1 増やして取得を始める)",
  (name, ...expected) => {
    const slot = SLOTS[name ?? ""];
    if (slot === undefined) {
      throw new Error(`知らない状態: ${name}`);
    }
    expect(
      events.map((event) => {
        const transition = EVENTS[event]?.(slot);
        return transition && nameOf(transition);
      }),
    ).toEqual(expected);
  },
);
