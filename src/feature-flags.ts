import type { CompanyId } from "@taimei-code/auth-client/consumer-api";

export const FEATURE_FLAGS_BINDING = "FLAGS";

export type FeatureFlagsEnv = {
  readonly [FEATURE_FLAGS_BINDING]: {
    getBooleanDetails(
      flag: string,
      defaultValue: false,
      context: { readonly companyId: CompanyId },
    ): Promise<{
      readonly value: boolean;
      readonly reason?: string;
      readonly errorCode?: string;
    }>;
  };
};
