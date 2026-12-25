import { Match, Option } from "effect";

export type Idle = Readonly<{ _tag: "Idle" }>;
export type Loading = Readonly<{ _tag: "Loading" }>;
export type Refreshing<Value> = Readonly<{ _tag: "Refreshing"; data: Value }>;
export type Failure<E> = Readonly<{ _tag: "Failure"; error: E }>;
export type Stale<Value, E> = Readonly<{
  _tag: "Stale";
  error: E;
  data: Value;
}>;
export type Success<Value> = Readonly<{ _tag: "Success"; data: Value }>;

export type AsyncData<Value, E> =
  | Idle
  | Loading
  | Refreshing<Value>
  | Failure<E>
  | Stale<Value, E>
  | Success<Value>;

export const Idle = (): Idle => ({ _tag: "Idle" });

export const Loading = (): Loading => ({ _tag: "Loading" });

export const Refreshing = <Value>({
  data,
}: Readonly<{ data: Value }>): Refreshing<Value> => ({
  _tag: "Refreshing",
  data,
});

export const Failure = <E>({ error }: Readonly<{ error: E }>): Failure<E> => ({
  _tag: "Failure",
  error,
});

export const Stale = <Value, E>({
  error,
  data,
}: Readonly<{ error: E; data: Value }>): Stale<Value, E> => ({
  _tag: "Stale",
  error,
  data,
});

export const Success = <Value>({
  data,
}: Readonly<{ data: Value }>): Success<Value> => ({ _tag: "Success", data });

export const isLoading = <Value, E>(
  self: AsyncData<Value, E>,
): self is Loading => self._tag === "Loading";

export const isPending = <Value, E>(
  self: AsyncData<Value, E>,
): self is Loading | Refreshing<Value> =>
  isLoading(self) || self._tag === "Refreshing";

export const getData = <Value, E>(
  self: AsyncData<Value, E>,
): Option.Option<Value> =>
  Match.valueTags(self, {
    Idle: () => Option.none(),
    Loading: () => Option.none(),
    Refreshing: ({ data }) => Option.some(data),
    Failure: () => Option.none(),
    Stale: ({ data }) => Option.some(data),
    Success: ({ data }) => Option.some(data),
  });

export const getError = <Value, E>(
  self: AsyncData<Value, E>,
): Option.Option<E> =>
  Match.valueTags(self, {
    Idle: () => Option.none(),
    Loading: () => Option.none(),
    Refreshing: () => Option.none(),
    Failure: ({ error }) => Option.some(error),
    Stale: ({ error }) => Option.some(error),
    Success: () => Option.none(),
  });

export const matchData = <Value, E, Empty, Failed, Shown>(
  self: AsyncData<Value, E>,
  handlers: Readonly<{
    onEmpty: () => Empty;
    onFailure: (error: E) => Failed;
    onData: (data: Value) => Shown;
  }>,
): Empty | Failed | Shown =>
  Option.match(getData(self), {
    onNone: () =>
      Option.match(getError(self), {
        onNone: handlers.onEmpty,
        onSome: handlers.onFailure,
      }),
    onSome: handlers.onData,
  });
