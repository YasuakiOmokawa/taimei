export type FlagRegistry<Flag extends string = string> = {
  readonly [F in Flag]: { readonly removedBy: `#${number}` };
};

export const FEATURE_FLAG_REGISTRY = {
  effect_ui_dashboard: { removedBy: "#789" },
} as const satisfies FlagRegistry;

export type FeatureFlag = keyof typeof FEATURE_FLAG_REGISTRY;
