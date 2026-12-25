import { Match, Option, Result, Schema } from "effect";
import * as AsyncData from "./async-data";

type Slot<Tag extends string, Data> = Readonly<{
  _tag: Tag;
  request: number;
  data: Data;
}>;

type Refreshing<Value> = AsyncData.Refreshing<Value>;
type Stale<Value> = AsyncData.Stale<Value, string>;
type Success<Value> = AsyncData.Success<Value>;

export type CacheSlot<Value> =
  | Slot<"Empty", AsyncData.Idle>
  | Slot<"Loading", AsyncData.Loading>
  | Slot<"Prefetching", AsyncData.Loading>
  | Slot<"Prefetched", Success<Value>>
  | Slot<"Shown", Success<Value>>
  | Slot<"Refreshing", Refreshing<Value>>
  | Slot<"RefreshFailed", Stale<Value>>
  | Slot<"Failed", AsyncData.Failure<string>>
  | Slot<
      "Outdated",
      AsyncData.Loading | Refreshing<Value> | Stale<Value> | Success<Value>
    >;

export const schemaOf = <Value, Encoded>(
  value: Schema.Codec<Value, Encoded>,
) => {
  const idle = Schema.TaggedStruct("Idle", {});
  const loading = Schema.TaggedStruct("Loading", {});
  const success = Schema.TaggedStruct("Success", { data: value });
  const refreshing = Schema.TaggedStruct("Refreshing", { data: value });
  const stale = Schema.TaggedStruct("Stale", {
    error: Schema.String,
    data: value,
  });
  const failure = Schema.TaggedStruct("Failure", { error: Schema.String });
  const slot = <const Tag extends string, Data extends Schema.Top>(
    tag: Tag,
    data: Data,
  ) => Schema.TaggedStruct(tag, { request: Schema.Int, data });
  return Schema.Union([
    slot("Empty", idle),
    slot("Loading", loading),
    slot("Prefetching", loading),
    slot("Prefetched", success),
    slot("Shown", success),
    slot("Refreshing", refreshing),
    slot("RefreshFailed", stale),
    slot("Failed", failure),
    slot("Outdated", Schema.Union([loading, refreshing, stale, success])),
  ]);
};

export const empty = <Value>(): CacheSlot<Value> => ({
  _tag: "Empty",
  request: 0,
  data: AsyncData.Idle(),
});

export type Transition<Value> = Readonly<{
  slot: CacheSlot<Value>;
  load: Option.Option<number>;
}>;

const stay = <Value>(slot: CacheSlot<Value>): Transition<Value> => ({
  slot,
  load: Option.none(),
});

const loading = <Value>(
  from: CacheSlot<Value>,
  to: (request: number) => CacheSlot<Value>,
): Transition<Value> => {
  const request = from.request + 1;
  return { slot: to(request), load: Option.some(request) };
};

const loadingAs =
  <Value>(tag: "Loading" | "Prefetching") =>
  (request: number): CacheSlot<Value> => ({
    _tag: tag,
    request,
    data: AsyncData.Loading(),
  });

const refreshingWith =
  <Value>(value: Value) =>
  (request: number): CacheSlot<Value> => ({
    _tag: "Refreshing",
    request,
    data: { _tag: "Refreshing", data: value },
  });

type OutdatedData<Value> = Extract<
  CacheSlot<Value>,
  { _tag: "Outdated" }
>["data"];

const outdatedWith =
  <Value>(data: OutdatedData<Value>) =>
  (request: number): CacheSlot<Value> => ({ _tag: "Outdated", request, data });

const outdated = <Value>({
  request,
  data,
}: Readonly<{ request: number; data: OutdatedData<Value> }>) =>
  stay(outdatedWith<Value>(data)(request));

export const enter = <Value>(slot: CacheSlot<Value>): Transition<Value> =>
  Match.valueTags(slot, {
    Empty: () => loading(slot, loadingAs<Value>("Loading")),
    Loading: () => stay(slot),
    Prefetching: ({ request }) =>
      stay<Value>({ _tag: "Loading", request, data: AsyncData.Loading() }),
    Prefetched: ({ request, data }) =>
      stay<Value>({ _tag: "Shown", request, data }),
    Shown: ({ data }) => loading(slot, refreshingWith(data.data)),
    Refreshing: () => stay(slot),
    RefreshFailed: ({ data }) => loading(slot, refreshingWith(data.data)),
    Failed: () => loading(slot, loadingAs<Value>("Loading")),
    Outdated: () => loading(slot, loadingAs<Value>("Loading")),
  });

export const prefetch = <Value>(slot: CacheSlot<Value>): Transition<Value> =>
  Match.valueTags(slot, {
    Empty: () => loading(slot, loadingAs<Value>("Prefetching")),
    Loading: () => stay(slot),
    Prefetching: () => stay(slot),
    Prefetched: () => stay(slot),
    Shown: () => stay(slot),
    Refreshing: () => stay(slot),
    RefreshFailed: () => stay(slot),
    Failed: () => loading(slot, loadingAs<Value>("Prefetching")),
    Outdated: () => stay(slot),
  });

const settled = <Value>(
  result: Result.Result<Value, string>,
  next: Readonly<{
    onSuccess: (data: Success<Value>) => CacheSlot<Value>;
    onFailure: (error: string) => CacheSlot<Value>;
  }>,
): Transition<Value> =>
  stay(
    Result.match(result, {
      onSuccess: (value) => next.onSuccess({ _tag: "Success", data: value }),
      onFailure: next.onFailure,
    }),
  );

export const settle = <Value>(
  slot: CacheSlot<Value>,
  request: number,
  result: Result.Result<Value, string>,
): Transition<Value> => {
  if (request !== slot.request) {
    return stay(slot);
  }
  const failed = (error: string): CacheSlot<Value> => ({
    _tag: "Failed",
    request,
    data: { _tag: "Failure", error },
  });
  return Match.valueTags(slot, {
    Empty: () => stay(slot),
    Loading: () =>
      settled(result, {
        onSuccess: (data) => ({ _tag: "Shown", request, data }),
        onFailure: failed,
      }),
    Prefetching: () =>
      settled(result, {
        onSuccess: (data) => ({ _tag: "Prefetched", request, data }),
        onFailure: failed,
      }),
    Prefetched: () => stay(slot),
    Shown: () => stay(slot),
    Refreshing: ({ data: { data: shown } }) =>
      settled(result, {
        onSuccess: (data) => ({ _tag: "Shown", request, data }),
        onFailure: (error) => ({
          _tag: "RefreshFailed",
          request,
          data: { _tag: "Stale", error, data: shown },
        }),
      }),
    RefreshFailed: () => stay(slot),
    Failed: () => stay(slot),
    Outdated: ({ data }) =>
      AsyncData.isPending(data)
        ? settled(result, {
            onSuccess: (success) => outdatedWith<Value>(success)(request),
            onFailure: (error) =>
              Option.match(AsyncData.getData(data), {
                onNone: () => failed(error),
                onSome: (shown) =>
                  outdatedWith<Value>({ _tag: "Stale", error, data: shown })(
                    request,
                  ),
              }),
          })
        : stay(slot),
  });
};

export const outdate = <Value>(slot: CacheSlot<Value>): Transition<Value> =>
  Match.valueTags(slot, {
    Empty: () => stay(slot),
    Loading: outdated<Value>,
    Prefetching: outdated<Value>,
    Prefetched: outdated<Value>,
    Shown: outdated<Value>,
    Refreshing: outdated<Value>,
    RefreshFailed: outdated<Value>,
    Failed: () => stay(slot),
    Outdated: () => stay(slot),
  });

export const refetch = <Value>(slot: CacheSlot<Value>): Transition<Value> =>
  Option.match(AsyncData.getData(slot.data), {
    onNone: () => loading(slot, loadingAs<Value>("Loading")),
    onSome: (shown) => loading(slot, refreshingWith(shown)),
  });

export const rewrite = <Value>(
  slot: CacheSlot<Value>,
  rewriteValue: (value: Value) => Value,
): Transition<Value> =>
  Match.valueTags(slot, {
    Empty: () => stay(slot),
    Loading: () => loading(slot, loadingAs<Value>("Loading")),
    Prefetching: () => loading(slot, loadingAs<Value>("Prefetching")),
    Prefetched: ({ request, data }) =>
      stay<Value>({
        _tag: "Prefetched",
        request,
        data: { _tag: "Success", data: rewriteValue(data.data) },
      }),
    Shown: ({ request, data }) =>
      stay<Value>({
        _tag: "Shown",
        request,
        data: { _tag: "Success", data: rewriteValue(data.data) },
      }),
    Refreshing: ({ data }) =>
      loading(slot, refreshingWith(rewriteValue(data.data))),
    RefreshFailed: ({ request, data }) =>
      stay<Value>({
        _tag: "RefreshFailed",
        request,
        data: { ...data, data: rewriteValue(data.data) },
      }),
    Failed: () => stay(slot),
    Outdated: ({ request, data }) =>
      Match.valueTags(data, {
        Loading: () => loading(slot, outdatedWith<Value>(data)),
        Refreshing: (refreshing) =>
          loading(
            slot,
            outdatedWith<Value>({
              _tag: "Refreshing",
              data: rewriteValue(refreshing.data),
            }),
          ),
        Stale: (stale) =>
          outdated<Value>({
            request,
            data: { ...stale, data: rewriteValue(stale.data) },
          }),
        Success: (success) =>
          outdated<Value>({
            request,
            data: { _tag: "Success", data: rewriteValue(success.data) },
          }),
      }),
  });
