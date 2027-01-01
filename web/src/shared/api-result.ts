import { Effect, Result } from "effect";
import { leaveToSignIn, reloadDocument } from "./document-navigation";
import { failureMessageOf } from "./failure-message";
import type { SpaHttpClient } from "./spa-http-client";

export type SpaClient = SpaHttpClient["Service"];

type FailureOfGroup<Group> = {
  [Endpoint in keyof Group]: Group[Endpoint] extends (
    ...args: never
  ) => Effect.Effect<unknown, infer Failure, unknown>
    ? Failure
    : never;
}[keyof Group];

export type ApiFailure = {
  [Name in keyof SpaClient]: FailureOfGroup<SpaClient[Name]>;
}[keyof SpaClient];

export const apiResultOf = <Value>(
  request: Effect.Effect<Value, ApiFailure>,
  failedMessage: string,
): Effect.Effect<Result.Result<Value, string>> =>
  request.pipe(
    Effect.map((value) => Result.succeed(value)),
    Effect.catchTags({
      Unauthenticated: () => leaveToSignIn,
      SessionChanged: () => reloadDocument,
      HttpClientError: Effect.die,
      SchemaError: Effect.die,
    }),
    Effect.catchCause((cause) =>
      Effect.succeed(Result.fail(failureMessageOf(cause, failedMessage))),
    ),
  );
