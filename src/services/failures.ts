import { Schema } from "effect";
import { DatabaseError } from "pg";

export class UnexpectedDbAnswer extends Schema.TaggedError<
  UnexpectedDbAnswer,
  { readonly brand: unique symbol }
>()("UnexpectedDbAnswer", {
  cause: Schema.Defect(),
}) {}

export class DbUnavailable extends Schema.TaggedError<
  DbUnavailable,
  { readonly brand: unique symbol }
>()("DbUnavailable", {
  cause: Schema.Defect(),
}) {}

export type DbFailure = UnexpectedDbAnswer | DbUnavailable;

export const isDbFailure = (failure: unknown): failure is DbFailure =>
  failure instanceof UnexpectedDbAnswer || failure instanceof DbUnavailable;

export const pgErrorOf = (cause: unknown) =>
  cause instanceof Error && cause.cause instanceof DatabaseError
    ? cause.cause
    : undefined;

export const failureOfDbError = (cause: unknown): DbFailure =>
  pgErrorOf(cause)
    ? new UnexpectedDbAnswer({ cause })
    : new DbUnavailable({ cause });
