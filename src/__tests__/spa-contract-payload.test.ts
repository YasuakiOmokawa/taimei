import type { SchemaAST } from "effect";
import { describe, expect, it } from "vitest";
import { SpaApi } from "../spa-contract";

const JSON_SHAPE_TAGS = new Set([
  "Objects",
  "Arrays",
  "String",
  "Number",
  "Boolean",
]);

const SIZE_LIMIT_CHECKS = new Set([
  "effect/schema/isMaxLength",
  "effect/schema/isFinite",
]);

type Endpoint = {
  readonly params: { readonly ast: SchemaAST.AST } | undefined;
  readonly payload: ReadonlyMap<
    string,
    { readonly schemas: ReadonlyArray<{ readonly ast: SchemaAST.AST }> }
  >;
};

const meaningsIn = (ast: SchemaAST.AST, at: string): string[] => {
  const node = ast as SchemaAST.AST & {
    readonly propertySignatures?: ReadonlyArray<{
      readonly name: PropertyKey;
      readonly type: SchemaAST.AST;
    }>;
    readonly elements?: ReadonlyArray<SchemaAST.AST>;
    readonly rest?: ReadonlyArray<SchemaAST.AST>;
  };
  const ownMeanings = [
    ...(JSON_SHAPE_TAGS.has(node._tag) ? [] : [`${at}: ${node._tag}`]),
    ...(node.encoding === undefined ? [] : [`${at}: encoding`]),
    ...(node.checks ?? [])
      .map((check) => check.annotations?.representation?.id ?? check._tag)
      .filter((id) => !SIZE_LIMIT_CHECKS.has(String(id)))
      .map((id) => `${at}: ${String(id)}`),
  ];
  return [
    ...ownMeanings,
    ...(node.propertySignatures ?? []).flatMap((property) =>
      meaningsIn(property.type, `${at}.${String(property.name)}`),
    ),
    ...[...(node.elements ?? []), ...(node.rest ?? [])].flatMap((element) =>
      meaningsIn(element, `${at}[]`),
    ),
  ];
};

const requestSchemas = Object.entries(SpaApi.groups).flatMap(
  ([groupName, group]) =>
    Object.entries(group.endpoints).flatMap(([endpointName, endpoint]) => {
      const { params, payload } = endpoint as unknown as Endpoint;
      const name = `${groupName}.${endpointName}`;
      return [
        ...(params === undefined
          ? []
          : [{ name: `${name} params`, ast: params.ast }]),
        ...[...payload.values()].flatMap(({ schemas }) =>
          schemas.map(({ ast }) => ({ name: `${name} payload`, ast })),
        ),
      ];
    }),
);

describe("契約 (src/spa-contract.ts) の要求の schema", () => {
  it("要求を持つ endpoint を見ている", () => {
    expect(requestSchemas.length).toBeGreaterThan(0);
  });

  it.each(requestSchemas)(
    "$name は JSON の形 (Struct・Array・String・Number・Boolean) と大きさの上限 (isMaxLength・isFinite) だけを書く。値の意味 (id の形・レベルの範囲・literal・brand) は Service が decode して tagged error にする",
    ({ name, ast }) => {
      expect(meaningsIn(ast, name)).toEqual([]);
    },
  );
});
