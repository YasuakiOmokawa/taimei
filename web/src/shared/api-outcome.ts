import { Effect } from "effect";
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

export const apiOutcomeOf = <Value, Outcome>(
  request: Effect.Effect<Value, ApiFailure>,
  failedMessage: string,
  outcomes: Readonly<{
    succeeded: (value: Value) => Outcome;
    failed: (message: string) => Outcome;
    requiredSignIn: () => Outcome;
    changedSession: () => Outcome;
  }>,
): Effect.Effect<Outcome> =>
  request.pipe(
    Effect.map(outcomes.succeeded),
    Effect.catchTags({
      Unauthenticated: () => Effect.sync(outcomes.requiredSignIn),
      SessionChanged: () => Effect.sync(outcomes.changedSession),
      HttpClientError: Effect.die,
      SchemaError: Effect.die,
    }),
    Effect.catchCause((cause) =>
      Effect.succeed(outcomes.failed(failureMessageOf(cause, failedMessage))),
    ),
  );
