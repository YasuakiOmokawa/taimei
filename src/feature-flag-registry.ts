export type FlagRegistry<Flag extends string = string> = {
  readonly [F in Flag]: { readonly removedBy: `#${number}` };
};

export const FEATURE_FLAG_REGISTRY = {} as const satisfies FlagRegistry;
