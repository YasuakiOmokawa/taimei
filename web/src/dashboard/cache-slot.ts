import { Option, Result, Schema } from "effect";

const request = Schema.Int;
const OnEnter = Schema.Literals(["refresh", "keep", "reload"]);

export const schemaOf = <Value, Encoded>(value: Schema.Codec<Value, Encoded>) =>
  Schema.Union([
    Schema.TaggedStruct("Empty", { request }),
    Schema.TaggedStruct("Failed", { request, error: Schema.String }),
    Schema.TaggedStruct("Loading", { request, onEnter: OnEnter }),
    Schema.TaggedStruct("Refreshing", {
      request,
      onEnter: Schema.Literals(["refresh", "reload"]),
      value,
    }),
    Schema.TaggedStruct("Loaded", { request, onEnter: OnEnter, value }),
  ]);
export type CacheSlot<Value> = ReturnType<
  typeof schemaOf<Value, unknown>
>["Type"];

export const empty = <Value>(): CacheSlot<Value> => ({
  _tag: "Empty",
  request: 0,
});

export const isPending = <Value>(slot: CacheSlot<Value>) =>
  slot._tag === "Loading" || slot._tag === "Refreshing";

export const valueOf = <Value>(slot: CacheSlot<Value>): Option.Option<Value> =>
  "value" in slot ? Option.some(slot.value) : Option.none();

export const match = <Value, Empty, Failed, Shown>(
  slot: CacheSlot<Value>,
  handlers: Readonly<{
    onEmpty: () => Empty;
    onFailure: (error: string) => Failed;
    onData: (value: Value) => Shown;
  }>,
): Empty | Failed | Shown => {
  if ("value" in slot) {
    return handlers.onData(slot.value);
  }
  return slot._tag === "Failed"
    ? handlers.onFailure(slot.error)
    : handlers.onEmpty();
};

const awaitsReload = <Value>(slot: CacheSlot<Value>) =>
  "onEnter" in slot && slot.onEnter === "reload";

export const refetch = <Value>(slot: CacheSlot<Value>): CacheSlot<Value> => {
  if (awaitsReload(slot)) {
    return slot;
  }
  const request = slot.request + 1;
  return "value" in slot
    ? { _tag: "Refreshing", request, onEnter: "refresh", value: slot.value }
    : { _tag: "Loading", request, onEnter: "refresh" };
};

export const enter = <Value>(slot: CacheSlot<Value>): CacheSlot<Value> => {
  if ("onEnter" in slot && slot.onEnter === "keep") {
    return { ...slot, onEnter: "refresh" };
  }
  if (awaitsReload(slot)) {
    return { _tag: "Loading", request: slot.request + 1, onEnter: "refresh" };
  }
  return isPending(slot) ? slot : refetch(slot);
};

export const prefetch = <Value>(slot: CacheSlot<Value>): CacheSlot<Value> =>
  "onEnter" in slot
    ? slot
    : { _tag: "Loading", request: slot.request + 1, onEnter: "keep" };

export const settle = <Value>(
  slot: CacheSlot<Value>,
  request: number,
  result: Result.Result<Value, string>,
): CacheSlot<Value> => {
  if (request !== slot.request) {
    return slot;
  }
  if (slot._tag !== "Loading" && slot._tag !== "Refreshing") {
    return slot;
  }
  const { onEnter } = slot;
  return Result.match(result, {
    onSuccess: (value) => ({ _tag: "Loaded", request, onEnter, value }),
    onFailure: (error) =>
      slot._tag === "Refreshing"
        ? { ...slot, _tag: "Loaded" }
        : { _tag: "Failed", request, error },
  });
};

export const outdate = <Value>(slot: CacheSlot<Value>): CacheSlot<Value> =>
  "onEnter" in slot && !awaitsReload(slot)
    ? { ...slot, onEnter: "reload" }
    : slot;

export const rewrite = <Value>(
  slot: CacheSlot<Value>,
  rewriteValue: (value: Value) => Value,
): CacheSlot<Value> => {
  const rewritten =
    "value" in slot ? { ...slot, value: rewriteValue(slot.value) } : slot;
  return isPending(rewritten)
    ? { ...rewritten, request: rewritten.request + 1 }
    : rewritten;
};
