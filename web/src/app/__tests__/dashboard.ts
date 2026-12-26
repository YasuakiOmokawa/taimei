import { Effect, Layer, type Scope } from "effect";
import { HttpApi } from "effect/http-api";
import { TestClock } from "effect/testing";
import { Router } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { it as test, vi } from "vitest";
import { SESSION_HEADER, SpaApi } from "../../../../src/spa-contract";
import {
  optionsOf,
  screenOf,
  watchScreen,
} from "../../shared/__tests__/screen";
import { SpaHttpClient } from "../../shared/spa-http-client";
import { DashboardApp } from "../dashboard/main";
import { DASHBOARD_BASE, DashboardRoute } from "../dashboard/route";

const ORIGIN = "https://app.example.com";

const uuid = (end: string) =>
  `00000000-0000-4000-8000-${end.padStart(12, "0")}`;

const ID_BY_NAME = {
  A: uuid("aa"),
  B: uuid("bb"),
  NEW: uuid("cc"),
  設計: uuid("a1"),
  実装: uuid("a2"),
  テスト: uuid("a3"),
};

type Name = keyof typeof ID_BY_NAME;

const withNames = (text: string) =>
  Object.entries(ID_BY_NAME).reduce(
    (shown, [name, id]) => shown.replaceAll(id, name),
    text,
  );

const withIds = (path: string) =>
  path
    .split("/")
    .map((part) => ID_BY_NAME[part as Name] ?? part)
    .join("/");

export const TEAMS = "/dashboard/teams";
export const TEAM_A = "/dashboard/teams/A";
export const TEAM_B = "/dashboard/teams/B";
export const MEMBERS = "/dashboard/members";

export const MANAGER = { userId: "u_1", name: "山田", canManage: true };
export const MEMBER = { ...MANAGER, canManage: false };

type SkillName = "設計" | "実装" | "テスト";
type Recorded = readonly [SkillName, level: number, wantsToLearn?: boolean];

export const team = ({
  id = "A",
  name = "開発",
  skills = ["設計", "実装"],
  assigned = ["u_3", "u_1"],
  levels = { u_1: [["設計", 2]] },
  members = { u_1: "山田", u_3: "鈴木", u_4: "田中", u_5: "佐藤" },
}: {
  readonly id?: Name;
  readonly name?: string;
  readonly skills?: readonly SkillName[];
  readonly assigned?: readonly string[];
  readonly levels?: Readonly<Record<string, readonly Recorded[]>>;
  readonly members?: Readonly<Record<string, string>>;
} = {}) => ({
  team: {
    id: ID_BY_NAME[id],
    name,
    skills: skills.map((skill) => ({ id: ID_BY_NAME[skill], name: skill })),
    assignedUserIds: assigned,
    levels: Object.entries(levels).flatMap(([userId, recorded]) =>
      recorded.map(([skill, level, wantsToLearn = false]) => ({
        userId,
        skillId: ID_BY_NAME[skill],
        level,
        wantsToLearn,
      })),
    ),
  },
  members: Object.entries(members).map(([userId, memberName]) => ({
    userId,
    name: memberName,
  })),
});

export const teams = (listed: Readonly<Partial<Record<Name, string>>>) => ({
  teams: Object.entries(listed).map(([id, name]) => ({
    id: ID_BY_NAME[id as Name],
    name,
  })),
});

class Failure {
  constructor(readonly tag: string) {}
}

export const refused = (tag: string) => new Failure(tag);

export const SESSION_UNVERIFIED_MESSAGE =
  "ログインの状態を確かめられませんでした。時間をおいてもう一度お試しください";

export const BROKEN = () => new Response(null, { status: 500 });

export const networkDown = () => Promise.reject(new TypeError("offline"));

export const markedAs = (mark: string, body: unknown) => () =>
  Response.json(body, { headers: { [SESSION_HEADER]: mark } });

const DEFAULT_REPLIES: Readonly<Record<string, unknown>> = {
  "GET /api/me": MANAGER,
  "GET /api/teams": teams({ A: "開発", B: "営業" }),
  "GET /api/teams/A": team(),
  "GET /api/teams/B": team({
    id: "B",
    name: "営業",
    skills: ["テスト"],
    assigned: ["u_1"],
    levels: {},
  }),
  "GET /api/members": {
    members: [{ name: "山田", email: "yamada@example.com", role: "OWNER" }],
  },
};

const DECLARED_FAILURES: { request: RegExp; tag: unknown; status: number }[] =
  [];
HttpApi.reflect(SpaApi, {
  onGroup: () => {},
  onEndpoint: ({ endpoint: { method, path }, errors }) => {
    const request = new RegExp(`^${method} ${path.replace(/:\w+/g, "[^/]+")}$`);
    for (const [status, failures] of errors) {
      for (const { ast } of failures) {
        DECLARED_FAILURES.push({
          request,
          tag: ast.annotations?.identifier,
          status,
        });
      }
    }
  },
});

type Responder = () => Response | Promise<Response>;

const responderOf = (request: string, answer: unknown): Responder => {
  if (!(answer instanceof Failure)) {
    return typeof answer === "function"
      ? () => answer()
      : () => Response.json(answer);
  }
  const { tag } = answer;
  const declared = DECLARED_FAILURES.find(
    (failure) => failure.request.test(request) && failure.tag === tag,
  );
  if (declared === undefined) {
    throw new Error(`${request} の契約に ${tag} は無い`);
  }
  const { status } = declared;
  return () => Response.json({ _tag: tag, teamId: "", userId: "" }, { status });
};

type Replies = Readonly<Record<string, unknown>>;

export const HELD: unique symbol = Symbol("応答を止める");

const stubApi = (replies: Replies, record: (event: string) => void) => {
  const answers = new Map<string, typeof HELD | Responder>();
  const on = (request: string, answer: unknown) => {
    answers.set(request, answer === HELD ? HELD : responderOf(request, answer));
  };
  for (const [request, answer] of Object.entries({
    ...DEFAULT_REPLIES,
    ...replies,
  })) {
    on(request, answer);
  }
  const waiting: {
    request: string;
    respond: (response: Response | Promise<Response>) => void;
  }[] = [];
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input);
    const request = withNames(`${init?.method ?? "GET"} ${pathname}`);
    const body =
      init?.body instanceof Uint8Array
        ? new TextDecoder().decode(init.body)
        : "";
    record(`${request} ${body}`.trim());
    const answer = answers.get(request);
    if (answer === HELD) {
      return new Promise<Response>((respond) => {
        waiting.push({ request, respond });
      });
    }
    return answer === undefined
      ? Promise.reject(new Error(`応答を決めていない要求: ${request}`))
      : Promise.resolve(answer());
  });
  return {
    on,
    answer: (request: string, answer: unknown, order = 0) =>
      Effect.suspend(() => {
        const held = waiting.filter((each) => each.request === request)[order];
        if (held === undefined) {
          throw new Error(`${request} を待っている要求が無い`);
        }
        waiting.splice(waiting.indexOf(held), 1);
        held.respond(responderOf(request, answer)());
        return TestHost.settle;
      }),
  };
};

const stubBrowser = (record: (event: string) => void) => {
  const dismissals: true[] = [];
  const location = {
    pathname: "",
    search: "",
    origin: ORIGIN,
    assign: (href: string) => record(`移る ${decodeURIComponent(href)}`),
    reload: () => record("読み直す"),
  };
  vi.stubGlobal("window", {
    location,
    scrollTo: ({ top, behavior }: ScrollToOptions) =>
      record(`scroll ${top} ${behavior}`),
    confirm: (question: string) => {
      const isDismissed = dismissals.pop() ?? false;
      record(`確認「${question}」${isDismissed ? "取り消す" : "OK"}`);
      return !isDismissed;
    },
  });
  return { location, dismissNextConfirm: () => dismissals.push(true) };
};

const openDashboard = Effect.fnUntraced(function* (
  href: string,
  replies: Replies,
) {
  const happened: string[] = [];
  const record = (event: string) => happened.push(`→ ${withNames(event)}`);
  const { location, dismissNextConfirm } = stubBrowser(record);
  const api = stubApi(replies, record);
  const moveTo = (to: string) => {
    location.pathname = withIds(to);
    return location.pathname;
  };
  DashboardRoute.setBase(DASHBOARD_BASE);
  const history = Router.memoryHistory(moveTo(href));
  const services = yield* Layer.build(
    Layer.merge(
      Router.memory({ routes: DashboardRoute, history }),
      SpaHttpClient.layer(ORIGIN),
    ),
  );
  const play = yield* HtmlPlay.make(
    DashboardApp,
    Router.props(DashboardRoute),
  ).pipe(Effect.provideContext(services));
  const { navigate } = yield* Effect.provideContext(Router.Router, services);
  yield* TestHost.settle;
  const { root } = play;
  const screen = () => screenOf(root.container).map(withNames);
  const watched = watchScreen(screen, happened);
  const settled = <E, R>(interaction: Effect.Effect<void, E, R>) =>
    Effect.andThen(interaction, TestHost.settle);
  const field = HtmlLocator.label;
  return {
    ...api,
    ...watched,
    dismissNextConfirm,
    screen,
    requested: () => happened.splice(0),
    title: () => root.head().title,
    history: () => history.entries().map(withNames),
    optionsOf: (label: string) =>
      optionsOf(root.get(field(label))).map(({ text }) => text),
    shows: (main: string) =>
      watched.shows(
        main,
        screenOf(root.get(HtmlLocator.role("main"))).map(withNames),
      ),
    showsAll: (wholeScreen: string) => watched.shows(wholeScreen),
    ignored: <E, R>(interaction: Effect.Effect<void, E, R>) =>
      Effect.andThen(interaction, play.expectIgnored()),
    press: (name: string) =>
      settled(play.click(HtmlLocator.role("button", { name }))),
    type: (label: string, value: string) =>
      settled(play.type(field(label), value)),
    choose: (label: string, value: string) =>
      settled(play.change(field(label), value)),
    toggle: (label: string) => settled(play.click(field(label))),
    enter: (label: string) => settled(play.submit(field(label))),
    hover: (name: string, pointerType: "mouse" | "touch" = "mouse") =>
      settled(
        play.fire(HtmlLocator.role("link", { name }), "pointerenter", {
          pointerType,
        }),
      ),
    go: (to: string) => Effect.suspend(() => settled(navigate(moveTo(to)))),
  };
});

export type Dashboard = Effect.Success<ReturnType<typeof openDashboard>>;

export type Steps = Generator<
  Effect.Effect<unknown, unknown, Scope.Scope | TestHost.TestHost>,
  void,
  unknown
>;

type At = string | readonly [href: string, replies: Replies];

const opened = <A>(
  at: At,
  use: (
    dashboard: Dashboard,
  ) => Effect.Effect<A, unknown, Scope.Scope | TestHost.TestHost>,
) => {
  const [href, replies] = typeof at === "string" ? [at, {}] : at;
  return Effect.runPromise(
    openDashboard(href, replies).pipe(
      Effect.flatMap(use),
      Effect.scoped,
      Effect.provide(
        TestHost.layer().pipe(Layer.provideMerge(TestClock.layer())),
      ),
      Effect.ensuring(Effect.sync(() => vi.unstubAllGlobals())),
    ),
  );
};

export const requestsOnOpening = (href: string) =>
  opened(href, (dashboard) =>
    Effect.sync(() =>
      dashboard.requested().map((request) => request.replace("→ GET ", "")),
    ),
  );

export const itOpening = (
  title: string,
  at: At,
  steps: (dashboard: Dashboard) => Steps,
) =>
  test(title, () =>
    opened(at, (dashboard) => Effect.gen(() => steps(dashboard))),
  );

export const it = (
  title: string,
  at: At,
  steps: (dashboard: Dashboard) => Steps,
) =>
  itOpening(title, at, (dashboard) => {
    dashboard.look();
    return steps(dashboard);
  });
