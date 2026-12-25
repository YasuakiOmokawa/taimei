import { vi } from "vitest";
import { SkillId, TeamId } from "../../../../db/ids";
import { SESSION_HEADER } from "../../../../src/spa-contract";

export const TEAM_ID = TeamId.make("00000000-0000-4000-8000-0000000000aa");
export const OTHER_TEAM_ID = TeamId.make(
  "00000000-0000-4000-8000-0000000000bb",
);
export const markedAs = (mark: string) => ({
  headers: { [SESSION_HEADER]: mark },
});

export const CREATED_TEAM_ID = TeamId.make(
  "00000000-0000-4000-8000-0000000000cc",
);
export const SKILL_ID = SkillId.make("00000000-0000-4000-8000-000000000001");

export const ME_PATH = "/api/me";
export const TEAMS_PATH = "/api/teams";
export const TEAM_PATH = `/api/teams/${TEAM_ID}`;
export const MEMBERS_PATH = "/api/members";

export const TEAMS_ROUTE = "/dashboard/teams";
export const TEAM_ROUTE = `/dashboard/teams/${TEAM_ID}`;
export const MEMBERS_ROUTE = "/dashboard/members";

export const MANAGER = { userId: "u_1", name: "山田 花子", canManage: true };
export const MEMBER = { userId: "u_2", name: "佐藤 次郎", canManage: false };

export const MEMBERS = {
  members: [
    { name: "山田 花子", email: "hanako@example.com", role: "OWNER" as const },
  ],
};

export const teamsNamed = (...names: readonly string[]) => ({
  teams: names.map((name, index) => ({
    id: [TEAM_ID, OTHER_TEAM_ID][index] ?? TEAM_ID,
    name,
  })),
});

export const teamPageWithMyLevel = (level: 0 | 1 | 2 | 3) => ({
  team: {
    id: TEAM_ID,
    name: "開発",
    skills: [{ id: SKILL_ID, name: "設計" }],
    assignedUserIds: [MANAGER.userId],
    levels: [
      { userId: MANAGER.userId, skillId: SKILL_ID, level, wantsToLearn: false },
    ],
  },
  members: [{ userId: MANAGER.userId, name: MANAGER.name }],
});

type SentRequest = Readonly<{ method: string; path: string; body: unknown }>;

const bodyOf = (body: RequestInit["body"]): unknown => {
  if (typeof body === "string") {
    return JSON.parse(body);
  }
  return body instanceof Uint8Array
    ? JSON.parse(new TextDecoder().decode(body))
    : undefined;
};

export const stubApi = (me: typeof MANAGER = MANAGER) => {
  const sent: SentRequest[] = [];
  const replies = new Map<string, () => Response>();
  const holding = new Set<string>();
  const heldByRequest = new Map<string, PromiseWithResolvers<Response>[]>();
  const replyTo = (request: string, body: unknown, init?: ResponseInit) => {
    holding.delete(request);
    replies.set(request, () => Response.json(body, init));
  };
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input);
    const method = init?.method ?? "GET";
    const request = `${method} ${pathname}`;
    sent.push({ method, path: pathname, body: bodyOf(init?.body) });
    if (holding.has(request)) {
      const held = Promise.withResolvers<Response>();
      heldByRequest.set(request, [...(heldByRequest.get(request) ?? []), held]);
      return held.promise;
    }
    const reply = replies.get(request);
    return reply === undefined
      ? Promise.reject(new Error(`応答を決めていない要求: ${request}`))
      : Promise.resolve(reply());
  });
  replyTo(`GET ${ME_PATH}`, me);
  replyTo(`GET ${TEAMS_PATH}`, teamsNamed("開発"));
  replyTo(`GET ${TEAM_PATH}`, teamPageWithMyLevel(1));
  replyTo(`GET ${MEMBERS_PATH}`, MEMBERS);
  return {
    replyTo,
    hold: (request: string) => {
      holding.add(request);
    },
    release: (
      request: string,
      order: number,
      body: unknown,
      init?: ResponseInit,
    ) => {
      const held = heldByRequest.get(request)?.[order];
      if (held === undefined) {
        throw new Error(`止めた要求が無い: ${request} の ${order} 番目`);
      }
      held.resolve(Response.json(body, init));
    },
    sentTo: (request: string) =>
      sent
        .filter(({ method, path }) => `${method} ${path}` === request)
        .map(({ body }) => body),
    getCountOf: (path: string) =>
      sent.filter(
        (request) => request.method === "GET" && request.path === path,
      ).length,
    getPaths: () =>
      sent
        .filter(({ method }) => method === "GET")
        .map(({ path }) => path)
        .sort(),
  };
};
