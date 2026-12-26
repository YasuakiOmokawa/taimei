import { Schema } from "effect";
import { DatabaseError } from "pg";

export class TeamServiceError extends Schema.TaggedError<
  TeamServiceError,
  { readonly brand: unique symbol }
>()("TeamServiceError", {
  cause: Schema.Defect(),
}) {}

export class DbUnavailable extends Schema.TaggedError<
  DbUnavailable,
  { readonly brand: unique symbol }
>()("DbUnavailable", {
  cause: Schema.Defect(),
}) {}

export type DbFailure = TeamServiceError | DbUnavailable;

export const isDbFailure = (failure: unknown): failure is DbFailure =>
  failure instanceof TeamServiceError || failure instanceof DbUnavailable;

export const pgErrorOf = (cause: unknown) =>
  cause instanceof Error && cause.cause instanceof DatabaseError
    ? cause.cause
    : undefined;

export const failureOfDbError = (cause: unknown): DbFailure =>
  pgErrorOf(cause)
    ? new TeamServiceError({ cause })
    : new DbUnavailable({ cause });
