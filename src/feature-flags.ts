import type { CompanyId } from "@taimei-code/auth-client/consumer-api";
import { Effect, Record } from "effect";
import type { FlagRegistry } from "./feature-flag-registry";

export const FEATURE_FLAGS_BINDING = "FLAGS";

export type FeatureFlagsEnv = {
  readonly [FEATURE_FLAGS_BINDING]: {
    getBooleanDetails(
      flag: string,
      defaultValue: false,
      context: {
        readonly companyId: CompanyId;
        readonly targetingKey: CompanyId;
      },
    ): Promise<{
      readonly value: boolean;
      readonly reason?: string;
      readonly errorCode?: string;
    }>;
  };
};

const UNRELEASED = false;
const EVALUATION_TIMEOUT = "500 millis";
const DISABLED_FLAG_REASON = "DISABLED";
const MISSING_FLAG_ERROR_CODE = "FLAG_NOT_FOUND";

export const evaluationDetails = (
  env: FeatureFlagsEnv,
  flag: string,
  companyId: CompanyId,
) =>
  Effect.tryPromise(() =>
    env[FEATURE_FLAGS_BINDING].getBooleanDetails(flag, UNRELEASED, {
      companyId,
      targetingKey: companyId,
    }),
  ).pipe(Effect.timeout(EVALUATION_TIMEOUT));

const isReleased = (env: FeatureFlagsEnv, flag: string, companyId: CompanyId) =>
  evaluationDetails(env, flag, companyId).pipe(
    Effect.flatMap((details) => {
      if (
        details.reason === DISABLED_FLAG_REASON ||
        details.errorCode === MISSING_FLAG_ERROR_CODE
      ) {
        return Effect.succeed(UNRELEASED);
      }
      return details.errorCode === undefined
        ? Effect.succeed(details.value)
        : Effect.fail(details);
    }),
    Effect.catch((failure) =>
      Effect.logWarning("feature-flags: evaluation failed", flag, failure).pipe(
        Effect.as(UNRELEASED),
      ),
    ),
  );

export const releasedFeatures = <Flag extends string>(
  registry: FlagRegistry<Flag>,
  env: FeatureFlagsEnv,
  companyId: CompanyId,
) =>
  Effect.all(
    Record.map(registry, (_, flag) => isReleased(env, flag, companyId)),
    { concurrency: "unbounded" },
  );
