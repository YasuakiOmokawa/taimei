type AstNode = {
  readonly type: string;
  readonly name?: string;
  readonly value?: unknown;
  readonly computed?: boolean;
  readonly object?: AstNode;
  readonly property?: AstNode;
  readonly callee?: AstNode;
  readonly arguments?: readonly AstNode[];
  readonly left?: AstNode;
  readonly init?: AstNode;
  readonly operator?: string;
  readonly key?: AstNode;
  readonly source?: AstNode | null;
  readonly imported?: AstNode;
  readonly local?: AstNode;
  readonly importKind?: string;
  readonly body?: readonly AstNode[];
  readonly specifiers?: readonly AstNode[];
  readonly parent?: AstNode;
  readonly id?: AstNode | null;
  readonly typeAnnotation?: AstNode;
  readonly expression?: AstNode;
  readonly expressions?: readonly AstNode[];
  readonly properties?: readonly AstNode[];
  readonly argument?: AstNode | null;
  readonly consequent?: AstNode;
  readonly alternate?: AstNode | null;
  readonly right?: AstNode;
};

type Definition = {
  readonly type: string;
  readonly name: AstNode;
};

type Variable = {
  readonly defs: readonly Definition[];
};

type Scope = {
  readonly set: ReadonlyMap<string, unknown>;
  readonly upper: Scope | null;
  readonly childScopes: readonly Scope[];
  readonly variables: readonly Variable[];
};

type Comment = {
  readonly type: "Line" | "Block" | "Shebang";
  readonly value: string;
  readonly range: readonly [number, number];
};

type RuleContext = {
  readonly report: (descriptor: {
    readonly node: AstNode | Comment;
    readonly message: string;
  }) => void;
  readonly sourceCode: {
    readonly getAncestors: (node: AstNode) => readonly AstNode[];
    readonly getScope: (node: AstNode) => Scope;
    readonly getAllComments: () => readonly Comment[];
    readonly getText: (node: AstNode) => string;
    readonly text: string;
  };
};

type Visitors = Readonly<Record<string, (node: AstNode) => void>>;

const memberPathOf = (node: AstNode | undefined): string => {
  if (node?.type === "Identifier") {
    return node.name ?? "";
  }
  if (node?.type === "MemberExpression" && node.computed !== true) {
    return `${memberPathOf(node.object)}.${node.property?.name ?? ""}`;
  }
  return "";
};

const endsWithMemberPath = (path: string, suffix: string) =>
  path === suffix || path.endsWith(`.${suffix}`);

const BROWSER_GLOBALS = new Set([
  "window",
  "document",
  "navigator",
  "location",
  "history",
  "fetch",
]);

const TIMER_GLOBALS = new Set([
  "setTimeout",
  "setInterval",
  "requestAnimationFrame",
]);

const FORM_ELEMENTS = new Set(["button", "input", "textarea", "select"]);

const SVG_ELEMENTS = new Set(["svg"]);

const MUTATION_ENDPOINT_GROUPS = new Set(["teamManagement", "myLevels"]);

const SPA_CLIENT_NAME = "client";

const SPA_CLIENT_ACCESSOR = "SpaHttpClient.use";

const APPLICATION_STARTS = new Set(
  ["embed", "hydrate", "makeApplication", "makeElement", "run"].map(
    (name) => `Runtime.${name}`,
  ),
);

const isFunctionNode = (node: AstNode) =>
  node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression";

const DEFERRING_EFFECT_FUNCTION = /^Effect\.(?!\w*Eager$)\w+$/;

const EFFECT_FUNCTION_MAKERS = new Set(["Effect.fn", "Effect.fnUntraced"]);

const EFFECT_FUNCTIONS_TAKING_OBJECT = new Set([
  "Effect.try",
  "Effect.tryPromise",
]);

const runsArgumentLater = (callee: AstNode | undefined) =>
  DEFERRING_EFFECT_FUNCTION.test(memberPathOf(callee)) ||
  (callee?.type === "CallExpression" &&
    EFFECT_FUNCTION_MAKERS.has(memberPathOf(callee.callee))) ||
  memberPathOf(callee) === "Command.make" ||
  endsWithMemberPath(memberPathOf(callee), "toLayer");

const calleeTaking = (argument: AstNode | undefined) =>
  argument?.parent?.type === "CallExpression"
    ? argument.parent.callee
    : undefined;

const isInObjectTakenByEffect = (node: AstNode) =>
  node.parent?.type === "Property" &&
  EFFECT_FUNCTIONS_TAKING_OBJECT.has(
    memberPathOf(calleeTaking(node.parent.parent)),
  );

const isDeferredByRuntime = (node: AstNode) =>
  (node.type === "Property" && node.key?.name === "execute") ||
  (isFunctionNode(node) &&
    (runsArgumentLater(calleeTaking(node)) || isInObjectTakenByEffect(node)));

const isDeclaredIn = (scope: Scope | null, name: string): boolean =>
  scope !== null && (scope.set.has(name) || isDeclaredIn(scope.upper, name));

const namedNode = (parent: AstNode | undefined) =>
  parent?.type === "MemberExpression" ? parent.property : parent?.key;

const isPropertyName = (node: AstNode) =>
  node.parent?.computed !== true && namedNode(node.parent) === node;

const isGlobalReference = (context: RuleContext, node: AstNode, name: string) =>
  !isPropertyName(node) &&
  !isDeclaredIn(context.sourceCode.getScope(node), name);

const ELEMENT_MAKERS_TAKING_NAME = new Set(["h.keyed", "h.el"]);

const noElementOfH = (
  elements: ReadonlySet<string>,
  messageOf: (element: string) => string,
) => ({
  create: (context: RuleContext): Visitors => ({
    MemberExpression: (node) => {
      const element = node.property?.name ?? "";
      if (
        node.computed !== true &&
        node.object?.name === "h" &&
        elements.has(element)
      ) {
        context.report({ node, message: messageOf(element) });
      }
    },
    CallExpression: (node) => {
      const element = node.arguments?.[0]?.value;
      if (
        ELEMENT_MAKERS_TAKING_NAME.has(memberPathOf(node.callee)) &&
        typeof element === "string" &&
        elements.has(element)
      ) {
        context.report({ node, message: messageOf(element) });
      }
    },
  }),
});

const isSpaClient = (node: AstNode | undefined) =>
  node?.type === "Identifier" && node.name === SPA_CLIENT_NAME;

const isTakenFromSpaClient = (pattern: AstNode | undefined) => {
  const holder = pattern?.parent;
  return (
    (holder?.type === "VariableDeclarator" && isSpaClient(holder.init)) ||
    memberPathOf(holder?.parent?.callee) === SPA_CLIENT_ACCESSOR
  );
};

const mutationEndpointOnlyInMutationModule = {
  create: (context: RuleContext): Visitors => {
    const reportGroup = (node: AstNode) => {
      const named = namedNode(node);
      const group = node.computed === true ? named?.value : named?.name;
      if (typeof group === "string" && MUTATION_ENDPOINT_GROUPS.has(group)) {
        context.report({
          node,
          message: `更新の endpoint (client.${group}) を呼ぶのは web/src/dashboard/mutation.ts の Command だけ。page は操作を event で知らせ、application が Mutation の submit で始める`,
        });
      }
    };
    return {
      MemberExpression: (node) => {
        if (isSpaClient(node.object)) {
          reportGroup(node);
        }
      },
      Property: (node) => {
        if (
          node.parent?.type === "ObjectPattern" &&
          isTakenFromSpaClient(node.parent)
        ) {
          reportGroup(node);
        }
      },
    };
  },
};

const noEffectRunInWeb = {
  create: (context: RuleContext): Visitors => ({
    MemberExpression: (node) => {
      if (memberPathOf(node).startsWith("Effect.run")) {
        context.report({
          node,
          message:
            "web の画面は Effect を自分で走らせない。update か init の step に Command を足し、runtime が走らせる。Effect.run* を書けるのは、application の起動 (web/src/app/started-in-root.ts) と web/prerender.ts だけ",
        });
      }
    },
  }),
};

const EFFECT_UI_TESTING = /^effect\/ui(\/html)?\/testing$/;

const WITHOUT_END_CHECK = [
  "Story.start",
  "Scene.start",
  "HtmlScene.start",
  "Effect.scoped",
];

const bypassesTestRunners = (memberPath: string) =>
  memberPath.startsWith("Effect.run") ||
  WITHOUT_END_CHECK.some((bypass) => endsWithMemberPath(memberPath, bypass));

const effectUiTestRunsThroughRunners = {
  create: (context: RuleContext): Visitors => {
    let importsTesting = false;
    return {
      ImportDeclaration: (node) => {
        importsTesting ||=
          isValueImportDeclaration(node) &&
          EFFECT_UI_TESTING.test(String(node.source?.value));
      },
      MemberExpression: (node) => {
        if (importsTesting && bypassesTestRunners(memberPathOf(node))) {
          context.report({
            node,
            message:
              "effect/ui の試験は web/src/shared/__tests__/effect-ui-runners.ts の runScoped (Story・Scene) か runOnTestHost (Play) で走らせ、Story.start・Scene.start・HtmlScene.start・Effect.scoped・Effect.run* を直に書かない。解決していない Command が残ると落とす検査は、make を helper の Scope で走らせた時だけ効く",
          });
        }
      },
    };
  },
};

const noBrowserGlobalOutsideCommand = {
  create: (context: RuleContext): Visitors => ({
    Identifier: (node) => {
      const name = node.name ?? "";
      if (
        BROWSER_GLOBALS.has(name) &&
        isGlobalReference(context, node, name) &&
        !context.sourceCode.getAncestors(node).some(isDeferredByRuntime)
      ) {
        context.report({
          node,
          message: `update・view・init は ${name} に触れない。Command の body (Command.make・toLayer に渡す関数) か、Effect.sync などに渡す関数の中に置く`,
        });
      }
    },
  }),
};

const noTimerInWeb = {
  create: (context: RuleContext): Visitors => ({
    Identifier: (node) => {
      const name = node.name ?? "";
      if (TIMER_GLOBALS.has(name) && isGlobalReference(context, node, name)) {
        context.report({
          node,
          message: `web の画面は ${name} を使わない。待つのは Effect.sleep、次の描画は Subscription で書く`,
        });
      }
    },
  }),
};

const APPLICATION_START_MESSAGE =
  "は web/foldkit/app/start-application.ts の startApplication だけが呼ぶ (resources の渡し忘れを型で止めるため)";

const RUNTIME_ALIAS_MESSAGE =
  "Foldkit の Runtime は別名や namespace で import しない (application を起動する関数を startApplication の外で呼ぶ code を lint が見つけられなくなる)";

const RUNTIME_SOURCES: ReadonlySet<unknown> = new Set([
  "foldkit",
  "foldkit/runtime",
]);

const isTypeOnlyImport = (specifier: AstNode) =>
  specifier.importKind === "type" || specifier.parent?.importKind === "type";

const sourceOf = (specifier: AstNode) => specifier.parent?.source?.value;

const importsApplicationStart = (specifier: AstNode) =>
  sourceOf(specifier) === "foldkit/runtime" &&
  APPLICATION_STARTS.has(`Runtime.${specifier.imported?.name}`);

const aliasesRuntime = (specifier: AstNode) =>
  sourceOf(specifier) === "foldkit" &&
  specifier.imported?.name === "Runtime" &&
  specifier.local?.name !== "Runtime" &&
  !isTypeOnlyImport(specifier);

const noDirectApplicationStart = {
  create: (context: RuleContext): Visitors => ({
    MemberExpression: (node) => {
      const path = memberPathOf(node);
      if (APPLICATION_STARTS.has(path)) {
        context.report({
          node,
          message: `${path} ${APPLICATION_START_MESSAGE}`,
        });
      }
    },
    ImportSpecifier: (node) => {
      if (importsApplicationStart(node)) {
        context.report({
          node,
          message: `${node.imported?.name} ${APPLICATION_START_MESSAGE}`,
        });
      }
      if (aliasesRuntime(node)) {
        context.report({ node, message: RUNTIME_ALIAS_MESSAGE });
      }
    },
    ImportNamespaceSpecifier: (node) => {
      if (RUNTIME_SOURCES.has(sourceOf(node)) && !isTypeOnlyImport(node)) {
        context.report({ node, message: RUNTIME_ALIAS_MESSAGE });
      }
    },
  }),
};

const MUTATION_MODULE = /(^|\/)mutation$/;

const STARTS_WITH_UPPERCASE = /^[A-Z]/;

const MUTATION_START_MESSAGE =
  "更新の Command を作るのは web/foldkit/dashboard/mutation.ts の submit だけ。application は Mutation の submit で更新を始める (送信中の二度目を submit が捨てる)";

const MUTATION_NAMESPACE_MESSAGE =
  "更新の module は import * as Mutation で読み、別名・分割代入・名前の import で取り出さない (取り出した Command の呼び出しを lint が見つけられなくなる)";

const importsMutationModule = (specifier: AstNode) => {
  const source = sourceOf(specifier);
  return typeof source === "string" && MUTATION_MODULE.test(source);
};

const mutationStartOnlyThroughSubmit = {
  create: (context: RuleContext): Visitors => {
    const namespaces = new Set<string>();
    return {
      ImportNamespaceSpecifier: (node) => {
        if (importsMutationModule(node)) {
          namespaces.add(node.local?.name ?? "");
        }
      },
      ImportSpecifier: (node) => {
        if (importsMutationModule(node) && !isTypeOnlyImport(node)) {
          context.report({ node, message: MUTATION_NAMESPACE_MESSAGE });
        }
      },
      VariableDeclarator: (node) => {
        if (
          node.init?.type === "Identifier" &&
          namespaces.has(node.init.name ?? "")
        ) {
          context.report({ node, message: MUTATION_NAMESPACE_MESSAGE });
        }
      },
      CallExpression: (node) => {
        const [namespace, member, ...rest] = memberPathOf(node.callee).split(
          ".",
        );
        if (
          rest.length === 0 &&
          namespaces.has(namespace ?? "") &&
          STARTS_WITH_UPPERCASE.test(member ?? "")
        ) {
          context.report({ node, message: MUTATION_START_MESSAGE });
        }
      },
    };
  },
};

const LEAVING_DOCUMENT_MESSAGE =
  "document を離れる書き方 (location.assign・replace・reload、location とその property への代入) は web/src/shared/leave-spa.ts だけが書く。application はその口を Command の中で呼ぶ";

const LEAVING_DOCUMENT_CALLS = ["assign", "replace", "reload"].map(
  (method) => `location.${method}`,
);

const LOCATION_OR_ITS_PROPERTY = /(^|\.)location(\.[A-Za-z]+)?$/;

const leaveSpaOnlyInLeaveSpa = {
  create: (context: RuleContext): Visitors => {
    const report = (node: AstNode) =>
      context.report({ node, message: LEAVING_DOCUMENT_MESSAGE });
    return {
      MemberExpression: (node) => {
        const path = memberPathOf(node);
        if (
          LEAVING_DOCUMENT_CALLS.some((call) => endsWithMemberPath(path, call))
        ) {
          report(node);
        }
      },
      AssignmentExpression: (node) => {
        if (LOCATION_OR_ITS_PROPERTY.test(memberPathOf(node.left))) {
          report(node);
        }
      },
    };
  },
};

const noFoldkitNavigationLoad = {
  create: (context: RuleContext): Visitors => {
    const report = (node: AstNode) =>
      context.report({
        node,
        message:
          "foldkit/navigation の load は使わない。document を離れるのは web/src/shared/leave-spa.ts の口だけ",
      });
    return {
      MemberExpression: (node) => {
        if (endsWithMemberPath(memberPathOf(node), "Navigation.load")) {
          report(node);
        }
      },
      ImportSpecifier: (node) => {
        if (
          sourceOf(node) === "foldkit/navigation" &&
          node.imported?.name === "load" &&
          !isTypeOnlyImport(node)
        ) {
          report(node);
        }
      },
      ImportNamespaceSpecifier: (node) => {
        if (
          sourceOf(node) === "foldkit/navigation" &&
          !isTypeOnlyImport(node)
        ) {
          report(node);
        }
      },
    };
  },
};

const isValueImportDeclaration = (statement: AstNode) =>
  statement.type === "ImportDeclaration" &&
  statement.importKind !== "type" &&
  !(
    (statement.specifiers ?? []).length > 0 &&
    (statement.specifiers ?? []).every(
      (specifier) => specifier.importKind === "type",
    )
  );

const isValueImportOf = (statement: AstNode, module: string) =>
  isValueImportDeclaration(statement) &&
  `/${statement.source?.value}`.endsWith(`/${module}`);

const leaveSpaImportOnlyInApp = {
  create: (context: RuleContext): Visitors => ({
    ImportDeclaration: (node) => {
      if (isValueImportOf(node, "leave-spa")) {
        context.report({
          node,
          message:
            "document を離れるのは application (web/src/app/**) だけ。page は結果を event で知らせ、application の update が web/src/shared/leave-spa.ts の口を呼ぶ Command を足す",
        });
      }
    },
  }),
};

const importsFoldkit = (program: AstNode) =>
  (program.body ?? []).some(
    (statement) =>
      isValueImportDeclaration(statement) &&
      /^(foldkit|@foldkit\/)/.test(String(statement.source?.value)),
  );

const importsCommandOfEffectUi = (program: AstNode) =>
  (program.body ?? []).some(
    (statement) =>
      statement.source?.value === "effect/ui" &&
      isValueImportDeclaration(statement) &&
      (statement.specifiers ?? []).some(
        (specifier) =>
          specifier.imported?.name === "Command" &&
          !isTypeOnlyImport(specifier),
      ),
  );

const spaHttpClientOnlyInFilesThat = (
  makeCommands: (program: AstNode) => boolean,
  message: string,
) => ({
  create: (context: RuleContext): Visitors => ({
    Program: (program) => {
      if (makeCommands(program)) {
        return;
      }
      for (const statement of program.body ?? []) {
        if (isValueImportOf(statement, "spa-http-client")) {
          context.report({ node: statement, message });
        }
      }
    },
  }),
});

const isAstNode = (value: unknown): value is AstNode =>
  typeof value === "object" &&
  value !== null &&
  "type" in value &&
  typeof value.type === "string";

const ASSERTIONS = new Set([
  "TSAsExpression",
  "TSNonNullExpression",
  "TSSatisfiesExpression",
  "TSTypeAssertion",
]);

const withoutAssertion = (value: unknown): AstNode | undefined => {
  if (!isAstNode(value)) {
    return undefined;
  }
  return ASSERTIONS.has(value.type)
    ? withoutAssertion(value.expression)
    : value;
};

const propertiesOf = (value: unknown) => {
  const node = withoutAssertion(value);
  return node?.type === "ObjectExpression"
    ? (node.properties ?? []).filter(({ type }) => type === "Property")
    : [];
};

const keyNameOf = ({ computed, key }: AstNode) =>
  computed === true ? undefined : (key?.name ?? key?.value);

const propertyNamed = (value: unknown, name: string) =>
  propertiesOf(value).find((property) => keyNameOf(property) === name);

const COMPONENT_DEFINER = /\.(make|logic)$/;

const componentUpdateOf = ({ callee, arguments: given }: AstNode) =>
  COMPONENT_DEFINER.test(memberPathOf(callee)) &&
  ["init", "view"].some((name) => propertyNamed(given?.[0], name) !== undefined)
    ? propertyNamed(given?.[0], "update")
    : undefined;

const effectUiUpdateIsHandlerRecord = {
  create: (context: RuleContext): Visitors => ({
    CallExpression: (node) => {
      const update = componentUpdateOf(node);
      if (
        update !== undefined &&
        withoutAssertion(update.value)?.type !== "ObjectExpression"
      ) {
        context.report({
          node: update,
          message:
            "effect/ui の component の update は、message の tag ごとに handler を並べた object literal で書く (`update: { Tag: ($, message) => ... }`)。tag を足すと handler を書くまで型エラーになるので、1 つの関数・変数・Def.update(...) を渡さない",
        });
      }
    },
  }),
};

const noErrorInCommandService = {
  create: (context: RuleContext): Visitors => ({
    CallExpression: (node) => {
      const error = endsWithMemberPath(
        memberPathOf(node.callee?.callee),
        "Command.Service",
      )
        ? propertyNamed(node.arguments?.[1], "error")
        : undefined;
      if (error !== undefined) {
        context.report({
          node: error,
          message:
            "Command.Service に error を書かず、body の中で失敗を message に変えて success の message で返す。失敗の変え忘れは toLayer の型エラーになる",
        });
      }
    },
  }),
};

const possibleValuesOf = (value: unknown): readonly AstNode[] => {
  const node = withoutAssertion(value);
  if (node === undefined) {
    return [];
  }
  if (node.type === "ConditionalExpression") {
    return [node.consequent, node.alternate].flatMap(possibleValuesOf);
  }
  if (node.type === "LogicalExpression") {
    return [node.left, node.right].flatMap(possibleValuesOf);
  }
  return node.type === "SequenceExpression"
    ? possibleValuesOf(node.expressions?.at(-1))
    : [node];
};

const isModelBuiltOutsideStep = (node: AstNode) =>
  node.type === "ObjectExpression" ||
  (node.type === "CallExpression" &&
    endsWithMemberPath(memberPathOf(node.callee), "UiStruct.evolve"));

const isFunctionWithReturn = (node: AstNode) =>
  isFunctionNode(node) || node.type === "FunctionDeclaration";

const RUN_AS_SCRIPT_OR_HTML = /^(on[a-z]+|innerHTML|outerHTML|srcdoc)$/i;

const keyNamesIn = (value: unknown): readonly unknown[] =>
  possibleValuesOf(value).flatMap(({ properties }) =>
    (properties ?? []).flatMap(({ type, computed, key, argument }) => {
      if (type === "SpreadElement") {
        return keyNamesIn(argument);
      }
      return [computed === true ? key?.value : (key?.name ?? key?.value)];
    }),
  );

const writtenNamesOf = ({ callee, arguments: given }: AstNode) => {
  const setter = memberPathOf(callee);
  if (/\.(attr|prop)$/.test(setter)) {
    return possibleValuesOf(given?.[0]).map(({ value }) => value);
  }
  return /\.(attrs|props)$/.test(setter) ? keyNamesIn(given?.[0]) : [];
};

const noStringRunAsScriptOrHtml = {
  create: (context: RuleContext): Visitors => ({
    CallExpression: (node) => {
      const name = writtenNamesOf(node).find((written) =>
        RUN_AS_SCRIPT_OR_HTML.test(String(written)),
      );
      if (name !== undefined) {
        context.report({
          node: node.callee?.property ?? node,
          message: `${name} を書かない。値が script か HTML として解釈され、利用者の入力が入ると script の注入になる。event は .on("click", message) のように .on で受け、文字は .children で描く`,
        });
      }
    },
  }),
};

const effectUiHandlerReturnsStep = {
  create: (context: RuleContext): Visitors => {
    const handlers = new Set<AstNode>();
    const reportBuiltModels = (returned: unknown) => {
      for (const node of possibleValuesOf(returned)) {
        if (isModelBuiltOutsideStep(node)) {
          context.report({
            node,
            message:
              "effect/ui の update の handler は $.evolve(...)・$.set(...) などの $ の step を返し、何も変えない時は $.model を返す。object literal や UiStruct.evolve(...) で作った Model を返さない",
          });
        }
      }
    };
    return {
      CallExpression: (node) => {
        for (const property of propertiesOf(componentUpdateOf(node)?.value)) {
          const handler = withoutAssertion(property.value);
          if (handler !== undefined && isFunctionNode(handler)) {
            handlers.add(handler);
            reportBuiltModels(handler.body);
          }
        }
      },
      ReturnStatement: (node) => {
        const owner = context.sourceCode
          .getAncestors(node)
          .findLast(isFunctionWithReturn);
        if (owner !== undefined && handlers.has(owner)) {
          reportBuiltModels(node.argument);
        }
      },
    };
  },
};

const FAILURE_LOOKUPS = new Set(
  ["Cause", "Exit"].flatMap((module) =>
    ["findErrorOption", "findError"].map((lookup) => `${module}.${lookup}`),
  ),
);

const causeLookupOnlyInFailureMessage = {
  create: (context: RuleContext): Visitors => ({
    MemberExpression: (node) => {
      if (FAILURE_LOOKUPS.has(memberPathOf(node))) {
        context.report({
          node,
          message:
            "Cause・Exit から失敗を取り出す (findErrorOption・findError) のは web/src/shared/failure-message.ts だけ。画面は failureMessageOf で文言に替える",
        });
      }
    },
  }),
};

const noSwitch = {
  create: (context: RuleContext): Visitors => ({
    SwitchStatement: (node) => {
      context.report({
        node,
        message:
          "tag ごとに分ける処理は switch ではなく Match.valueTags の表にする (fallow audit が変えた関数の CRAP で落とす)",
      });
    },
  }),
};

const NO_BRAND_CAST_MESSAGE =
  "id の brand (CompanyId・TeamId・SkillId) の値は as で作らず、契約 (@taimei-code/auth-client/consumer-api) の CompanyId か db/ids.ts の Schema で作る (decode か make)";

const BRAND_NAME = /\b(?:CompanyId|TeamId|SkillId)\b/;

const noBrandCast = {
  create: (context: RuleContext): Visitors => ({
    TSAsExpression: (node) => {
      if (
        node.typeAnnotation !== undefined &&
        BRAND_NAME.test(context.sourceCode.getText(node.typeAnnotation))
      ) {
        context.report({ node, message: NO_BRAND_CAST_MESSAGE });
      }
    },
  }),
};

const noLocalCompanyIdBrand = {
  create: (context: RuleContext): Visitors => ({
    CallExpression: (node) => {
      if (
        endsWithMemberPath(memberPathOf(node.callee), "brand") &&
        node.arguments?.length === 1 &&
        node.arguments[0]?.value === "CompanyId"
      ) {
        context.report({
          node,
          message:
            "事業所 id の brand は taimei で作らず、契約 (@taimei-code/auth-client/consumer-api) の CompanyId を使う。同じ名前の brand は型の上で区別されない",
        });
      }
    },
  }),
};

const COMPANY_COLUMN_FILTERS = new Set(["eq", "ne", "inArray", "notInArray"]);

const COMPANY_COLUMN = /\.companyId$/;

const withoutOptionalChain = (node: AstNode) =>
  node.type === "ChainExpression" && node.expression !== undefined
    ? node.expression
    : node;

const companyFilterOnly = {
  create: (context: RuleContext): Visitors => ({
    CallExpression: (node) => {
      const [column, ...rest] = node.arguments ?? [];
      if (
        column !== undefined &&
        rest.length === 1 &&
        COMPANY_COLUMN_FILTERS.has(memberPathOf(node.callee)) &&
        COMPANY_COLUMN.test(memberPathOf(withoutOptionalChain(column)))
      ) {
        context.report({
          node: column,
          message:
            "事業所の絞り込みは db/scoped.ts の companyFilter を通す (docs/adr/0002-company-data-scoping.md の D4)",
        });
      }
    },
  }),
};

const COMPANY_ID_MESSAGE =
  "CompanyId の make 系と、CompanyId だけを引数に取る呼び出し (decode、is、Array など) を書けるのは、session を確かめる src/auth.ts と、DB の行を読む src/lib/purge-departed.ts だけ。ほかの場所は session か DB から受け取った CompanyId を使う";

const MAKE_METHOD = /^make/;

const reportWhenOnlyArgumentIsCompanyId =
  (context: RuleContext) => (node: AstNode) => {
    if (
      node.arguments?.length === 1 &&
      node.arguments[0]?.type === "Identifier" &&
      node.arguments[0].name === "CompanyId"
    ) {
      context.report({ node, message: COMPANY_ID_MESSAGE });
    }
  };

const companyIdFromSessionOrDb = {
  create: (context: RuleContext): Visitors => ({
    MemberExpression: (node) => {
      if (
        node.computed !== true &&
        node.object?.type === "Identifier" &&
        node.object.name === "CompanyId" &&
        MAKE_METHOD.test(node.property?.name ?? "")
      ) {
        context.report({ node, message: COMPANY_ID_MESSAGE });
      }
    },
    CallExpression: reportWhenOnlyArgumentIsCompanyId(context),
    NewExpression: reportWhenOnlyArgumentIsCompanyId(context),
  }),
};

const DB_PROVIDER_ARGUMENT_COUNTS: ReadonlyMap<string, readonly number[]> =
  new Map([
    ["Effect.provideService", [1, 2]],
    ["Layer.succeed", [2]],
    ["Layer.sync", [2]],
    ["Layer.effect", [2]],
    ["Context.make", [2]],
  ]);

const DB_SERVICES = new Set(["Db", "ReadDb"]);

const testDbThroughAppRole = {
  create: (context: RuleContext): Visitors => ({
    CallExpression: (node) => {
      const [service, ...rest] = node.arguments ?? [];
      const argumentCounts =
        DB_PROVIDER_ARGUMENT_COUNTS.get(memberPathOf(node.callee)) ?? [];
      if (
        argumentCounts.includes(rest.length + 1) &&
        service?.type === "Identifier" &&
        DB_SERVICES.has(service.name ?? "")
      ) {
        context.report({
          node,
          message:
            "試験で Service に渡す db は、本番と同じ taimei_app の role の db にする。src/services/__tests__/db/test-db.ts の asAppRole か asAppRoleInCompany が渡す db を、provideAppDb・provideAppReadDb で渡す (superuser の tx は RLS を通らない)",
        });
      }
    },
  }),
};

const noSuperuserTxAsAppDb = {
  create: (context: RuleContext): Visitors => ({
    Property: (node) => {
      const passed = node.value as AstNode | undefined;
      if (
        node.parent?.type === "ObjectExpression" &&
        node.computed !== true &&
        node.key?.name === "db" &&
        passed?.type === "Identifier" &&
        passed.name === "tx"
      ) {
        context.report({
          node,
          message:
            "アプリのコード (purgeDeparted のように db を引数で受ける関数) に渡す db は、superuser の tx ではなく、src/services/__tests__/db/test-db.ts の asAppRole が渡す taimei_app の role の db にする。tx は seed と期待値の読み取りだけに使う",
        });
      }
    },
  }),
};

const REPOSITORY_NAME = /[Rr]epositor/;

const VALUE_BINDINGS = new Set([
  "Variable",
  "FunctionName",
  "ClassName",
  "ImportBinding",
  "Parameter",
  "CatchClause",
]);

const bindingsUnder = (scope: Scope): readonly Definition[] => [
  ...scope.variables.flatMap(({ defs }) => defs),
  ...scope.childScopes.flatMap(bindingsUnder),
];

const outermostScope = (scope: Scope): Scope =>
  scope.upper === null ? scope : outermostScope(scope.upper);

const NO_REPOSITORY_LAYER_MESSAGE =
  "Repository 層は作らない。Service は Db (drizzle) を直接使い、書き込みは src/services/team-queries.ts の runWrite で制約の違反を tagged error に写す";

const noRepositoryLayer = {
  create: (context: RuleContext): Visitors => {
    const reported = new Set<AstNode>();
    const reportRepositoryName = (name: AstNode | null | undefined) => {
      if (
        name != null &&
        REPOSITORY_NAME.test(name.name ?? "") &&
        !reported.has(name)
      ) {
        reported.add(name);
        context.report({ node: name, message: NO_REPOSITORY_LAYER_MESSAGE });
      }
    };
    return {
      Program: (program) => {
        for (const { type, name } of bindingsUnder(
          outermostScope(context.sourceCode.getScope(program)),
        )) {
          if (VALUE_BINDINGS.has(type)) {
            reportRepositoryName(name);
          }
        }
      },
      TSEnumDeclaration: (node) => reportRepositoryName(node.id),
    };
  },
};

const REPORTED_CONSOLE_CALLS = new Set(["console.error", "console.warn"]);

const reportThroughReportError = {
  create: (context: RuleContext): Visitors => ({
    CallExpression: (node) => {
      if (REPORTED_CONSOLE_CALLS.has(memberPathOf(node.callee))) {
        context.report({
          node: node.callee?.property ?? node,
          message:
            "失敗の報告は src/lib/report-error.ts の reportError を通す (Sentry にも送られる)",
        });
      }
    },
  }),
};

const FEATURE_FLAGS_BINDING_MESSAGE =
  "フィーチャーフラグの binding (env.FLAGS) を読むのは src/feature-flags.ts だけ。評価はその file に足し、ほかの file は env を渡して呼ぶ (失敗を未公開に倒す所を 1 つにする)";

const FEATURE_FLAGS_KEY = /^["']?FLAGS["']?$/;

const COMPUTED_FEATURE_FLAGS_KEY =
  /^(?:["'`]FLAGS["'`]|(?:\w+\.)?FEATURE_FLAGS_BINDING)$/;

const featureFlagsBindingOnlyInFeatureFlags = {
  create: (context: RuleContext): Visitors => {
    const reportBindingName = (node: AstNode) => {
      const named = namedNode(node);
      const key = node.computed
        ? COMPUTED_FEATURE_FLAGS_KEY
        : FEATURE_FLAGS_KEY;
      if (named && key.test(context.sourceCode.getText(named))) {
        context.report({ node, message: FEATURE_FLAGS_BINDING_MESSAGE });
      }
    };
    return {
      MemberExpression: reportBindingName,
      Property: (node) => {
        if (node.parent?.type === "ObjectPattern") {
          reportBindingName(node);
        }
      },
      ImportSpecifier: (node) => {
        if (
          node.imported?.name === "FEATURE_FLAGS_BINDING" &&
          node.local?.name !== node.imported.name
        ) {
          context.report({ node, message: FEATURE_FLAGS_BINDING_MESSAGE });
        }
      },
    };
  },
};

const LINT_SUPPRESSION_DIRECTIVE = /^\s*(oxlint|eslint)-(disable|enable)/;

const RULE_NAME = String.raw`[\w@][\w@/-]*`;

const NEXT_LINE_DIRECTIVE_WITH_REASON = new RegExp(
  `^\\s*oxlint-disable-next-line (${RULE_NAME}(?:, ${RULE_NAME})*) -- \\S`,
);

const disabledRulesOf = (comment: Comment) =>
  NEXT_LINE_DIRECTIVE_WITH_REASON.exec(comment.value)?.[1]?.split(", ") ?? [];

const names = (listed: string, rule: string) =>
  listed === rule || listed.endsWith(`/${rule}`);

const RULES_LIFTED_ONLY_BY_CONFIG: ReadonlyMap<string, string> = new Map([
  [
    "no-restricted-imports",
    "no-restricted-imports の例外は directive で外さず、oxlint.config.mts の制限の表の allowedIn に file を足す (その file でもほかの制限は効き続ける)",
  ],
  [
    "disable-directive-names-rule-and-reason",
    "lint の例外の書き方を見る rule (taimei/disable-directive-names-rule-and-reason) は directive で外さない",
  ],
]);

const isAloneOnLine = (comment: Comment, text: string) =>
  text
    .slice(text.lastIndexOf("\n", comment.range[0] - 1) + 1, comment.range[0])
    .trim() === "";

const directiveProblemOf = (comment: Comment, text: string) => {
  if (!LINT_SUPPRESSION_DIRECTIVE.test(comment.value)) {
    return undefined;
  }
  if (
    comment.type !== "Line" ||
    !isAloneOnLine(comment, text) ||
    !NEXT_LINE_DIRECTIVE_WITH_REASON.test(comment.value)
  ) {
    return "lint の例外は、外す行の上の行に // oxlint-disable-next-line <rule> -- <理由> だけを書く (file や範囲や行末で外さず、rule と理由を省かない)";
  }
  return [...RULES_LIFTED_ONLY_BY_CONFIG].find(([rule]) =>
    disabledRulesOf(comment).some((listed) => names(listed, rule)),
  )?.[1];
};

const disableDirectiveNamesRuleAndReason = {
  create: (context: RuleContext): Visitors => ({
    Program: () => {
      for (const comment of context.sourceCode.getAllComments()) {
        const message = directiveProblemOf(comment, context.sourceCode.text);
        if (message !== undefined) {
          context.report({ node: comment, message });
        }
      }
    },
  }),
};

const LINE_DIRECTIVES = [
  /^\/\s*<reference/,
  /^\s*@ts-expect-error/,
  /^\s*oxlint-disable-next-line\s/,
];

const BLOCK_DIRECTIVES = [/^\s*@vite-ignore/];

const DIRECTIVES_ALLOWED =
  "この file に効く directive (@ts-expect-error・oxlint-disable-next-line <rule>・/// <reference・@vite-ignore)";

const OUTSIDE_WEB_LINE_MARKERS = [/^\s*(ponytail|shortcut):/];

const OUTSIDE_WEB_BLOCK_MARKERS = [/^\*\s*@effect-leakable-service\s*$/];

const noCodeCommentAllowing = (
  lineDirectives: readonly RegExp[],
  blockDirectives: readonly RegExp[],
  allowed: string,
) => {
  const isDirective = (comment: Comment) =>
    comment.type === "Shebang" ||
    (comment.type === "Line" ? lineDirectives : blockDirectives).some(
      (directive) => directive.test(comment.value),
    );
  return {
    create: (context: RuleContext): Visitors => ({
      Program: () => {
        for (const comment of context.sourceCode.getAllComments()) {
          if (!isDirective(comment)) {
            context.report({
              node: comment,
              message: `コードにコメントを書かない (Foldkit の skill が挙げる // MODEL などの見出しと // NOTE も)。理由は名前・型・共有定数・test 名へ移す。書けるのは ${allowed} だけ`,
            });
          }
        }
      },
    }),
  };
};

export default {
  meta: { name: "taimei" },
  rules: {
    "no-effect-run-in-web": noEffectRunInWeb,
    "no-browser-global-outside-command": noBrowserGlobalOutsideCommand,
    "no-timer-in-web": noTimerInWeb,
    "no-raw-form-element": noElementOfH(
      FORM_ELEMENTS,
      (element) =>
        `h.${element} は web/src/shared/ui/ の部品だけが書く。画面は shared/ui/ の部品を使う`,
    ),
    "no-raw-svg-element": noElementOfH(
      SVG_ELEMENTS,
      () =>
        "<svg> を手で書かない。icon は lucide から取り、web/src/shared/ui/icon-view.ts の部品で描く",
    ),
    "no-direct-application-start": noDirectApplicationStart,
    "leave-spa-only-in-leave-spa": leaveSpaOnlyInLeaveSpa,
    "leave-spa-import-only-in-app": leaveSpaImportOnlyInApp,
    "no-foldkit-navigation-load": noFoldkitNavigationLoad,
    "spa-http-client-only-in-foldkit-files": spaHttpClientOnlyInFilesThat(
      importsFoldkit,
      "SpaHttpClient を使うのは Foldkit の file (Command の中) と application の起動 (web/foldkit/app/*/entry.ts) だけ",
    ),
    "spa-http-client-only-in-command-files": spaHttpClientOnlyInFilesThat(
      importsCommandOfEffectUi,
      "SpaHttpClient を使うのは、effect/ui の Command を import して Command を作る file と、application の起動 (web/src/app/*/entry.ts) だけ",
    ),
    "effect-ui-test-runs-through-runners": effectUiTestRunsThroughRunners,
    "effect-ui-update-is-handler-record": effectUiUpdateIsHandlerRecord,
    "no-error-in-command-service": noErrorInCommandService,
    "no-string-run-as-script-or-html": noStringRunAsScriptOrHtml,
    "effect-ui-handler-returns-step": effectUiHandlerReturnsStep,
    "mutation-start-only-through-submit": mutationStartOnlyThroughSubmit,
    "cause-lookup-only-in-failure-message": causeLookupOnlyInFailureMessage,
    "mutation-endpoint-only-in-mutation-module":
      mutationEndpointOnlyInMutationModule,
    "no-switch": noSwitch,
    "no-brand-cast": noBrandCast,
    "no-local-company-id-brand": noLocalCompanyIdBrand,
    "company-filter-only": companyFilterOnly,
    "company-id-from-session-or-db": companyIdFromSessionOrDb,
    "test-db-through-app-role": testDbThroughAppRole,
    "no-superuser-tx-as-app-db": noSuperuserTxAsAppDb,
    "no-repository-layer": noRepositoryLayer,
    "report-through-report-error": reportThroughReportError,
    "feature-flags-binding-only-in-feature-flags":
      featureFlagsBindingOnlyInFeatureFlags,
    "no-code-comment": noCodeCommentAllowing(
      LINE_DIRECTIVES,
      BLOCK_DIRECTIVES,
      DIRECTIVES_ALLOWED,
    ),
    "no-code-comment-outside-web": noCodeCommentAllowing(
      [...LINE_DIRECTIVES, ...OUTSIDE_WEB_LINE_MARKERS],
      [...BLOCK_DIRECTIVES, ...OUTSIDE_WEB_BLOCK_MARKERS],
      `${DIRECTIVES_ALLOWED}と、印 (// ponytail:・// shortcut:・/** @effect-leakable-service */)`,
    ),
    "disable-directive-names-rule-and-reason":
      disableDirectiveNamesRuleAndReason,
  },
};
