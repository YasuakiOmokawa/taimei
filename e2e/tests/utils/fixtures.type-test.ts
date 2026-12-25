import { test } from "./fixtures";
import type { Tag } from "./tags";

const body = async () => {};

export const testsWithoutKnownTag = () => {
  // @ts-expect-error tag の無い試験は、画面の名前で絞って流す時に漏れる
  test("tag が無い", body);
  // @ts-expect-error 一覧に無い tag は、画面の名前で絞って流す時に漏れる
  test("知らない tag", { tag: "@tems" }, body);
};

export const tagged = (tag: Tag) => test("tag がある", { tag }, body);
