import { HashMap, Option, type Result, Schema } from "effect";
import {
  Me,
  MemberList,
  TeamList,
  TeamPage,
} from "../../../../src/spa-contract";
import * as Cache from "../../dashboard/cache-slot";
import { Changed, type Sent } from "../../dashboard/mutation";
import { withMyLevels } from "../../dashboard/skill-matrix";
import { LoadTarget, SettledLoad } from "./load";
import { DashboardRoute } from "./route";

export const Caches = Schema.Struct({
  me: Cache.schemaOf(Me),
  teams: Cache.schemaOf(TeamList),
  teamById: Schema.HashMap(Schema.String, Cache.schemaOf(TeamPage)),
  members: Cache.schemaOf(MemberList),
});
export type Caches = typeof Caches.Type;

export const emptyCaches: Caches = {
  me: Cache.empty(),
  teams: Cache.empty(),
  teamById: HashMap.empty(),
  members: Cache.empty(),
};

export type CacheStep = Readonly<{
  caches: Caches;
  loads: ReadonlyArray<Readonly<{ target: LoadTarget; request: number }>>;
}>;

type Slot<Value> = Readonly<{
  target: LoadTarget;
  read: (caches: Caches) => Cache.CacheSlot<Value>;
  write: (caches: Caches, next: Cache.CacheSlot<Value>) => Caches;
}>;

const fieldSlot = <Field extends "me" | "teams" | "members">(
  field: Field,
  target: LoadTarget,
) => ({
  target,
  read: (caches: Caches) => caches[field],
  write: (caches: Caches, next: Caches[Field]): Caches => ({
    ...caches,
    [field]: next,
  }),
});

const meSlot: Slot<Me> = fieldSlot("me", LoadTarget.Me());

const teamsSlot: Slot<TeamList> = fieldSlot("teams", LoadTarget.Teams());

const membersSlot: Slot<MemberList> = fieldSlot(
  "members",
  LoadTarget.Members(),
);

const teamSlot = (teamId: string): Slot<TeamPage> => ({
  target: LoadTarget.Team({ teamId }),
  read: ({ teamById }) =>
    Option.getOrElse(HashMap.get(teamById, teamId), () =>
      Cache.empty<TeamPage>(),
    ),
  write: (caches, next) => ({
    ...caches,
    teamById: HashMap.set(caches.teamById, teamId, next),
  }),
});

export const teamCacheOf = (caches: Caches, teamId: string) =>
  teamSlot(teamId).read(caches);

const stepSlot =
  <Value>(
    slot: Slot<Value>,
    transition: (cached: Cache.CacheSlot<Value>) => Cache.CacheSlot<Value>,
  ) =>
  (caches: Caches): CacheStep => {
    const cached = slot.read(caches);
    const next = transition(cached);
    return {
      caches: next === cached ? caches : slot.write(caches, next),
      loads:
        next.request === cached.request
          ? []
          : [{ target: slot.target, request: next.request }],
    };
  };

type Step = (caches: Caches) => CacheStep;

const unchanged: Step = (caches) => ({ caches, loads: [] });

const inOrder =
  (...steps: ReadonlyArray<Step>): Step =>
  (caches) =>
    steps.reduce<CacheStep>((done, step) => {
      const next = step(done.caches);
      return { caches: next.caches, loads: [...done.loads, ...next.loads] };
    }, unchanged(caches));

const onRouteSlot = (
  route: DashboardRoute,
  toStep: <Value>(slot: Slot<Value>) => Step,
) =>
  DashboardRoute.match(route, {
    Home: () => unchanged,
    Teams: () => toStep(teamsSlot),
    Team: ({ params: { teamId } }) => toStep(teamSlot(teamId)),
    Members: () => toStep(membersSlot),
    NotFound: () => unchanged,
  });

export const enterRoute = (route: DashboardRoute) =>
  inOrder(
    stepSlot(meSlot, Cache.enter),
    onRouteSlot(route, (slot) => stepSlot(slot, Cache.enter)),
  );

export const prefetchRoute = (route: DashboardRoute) =>
  onRouteSlot(route, (slot) => stepSlot(slot, Cache.prefetch));

const settleSlot = <Value>(
  slot: Slot<Value>,
  {
    request,
    result,
  }: Readonly<{
    request: number;
    result: Result.Result<Value, string>;
  }>,
) => stepSlot(slot, (cached) => Cache.settle(cached, request, result));

export const settleLoad = (load: SettledLoad) =>
  SettledLoad.match(load, {
    Me: (settled) => settleSlot(meSlot, settled),
    Teams: (settled) => settleSlot(teamsSlot, settled),
    Team: ({ teamId, ...settled }) => settleSlot(teamSlot(teamId), settled),
    Members: (settled) => settleSlot(membersSlot, settled),
  });

const renewTeams = (route: DashboardRoute) =>
  stepSlot(teamsSlot, route._tag === "Teams" ? Cache.refetch : Cache.outdate);

export const reflectChange = (changed: Changed, route: DashboardRoute) =>
  Changed.match(changed, {
    TeamCreated: () => stepSlot(teamsSlot, Cache.outdate),
    Team: ({ teamId }) =>
      inOrder(renewTeams(route), stepSlot(teamSlot(teamId), Cache.refetch)),
    TeamDeleted: ({ teamId }) =>
      inOrder(renewTeams(route), stepSlot(teamSlot(teamId), Cache.outdate)),
    MyLevels: ({ teamId, myUserId, entries }) =>
      stepSlot(teamSlot(teamId), (cached) =>
        Cache.rewrite(cached, (page) => ({
          ...page,
          team: withMyLevels(page.team, myUserId, entries),
        })),
      ),
  });

export const reflectFailure = (sent: Sent) =>
  "teamId" in sent ? stepSlot(teamSlot(sent.teamId), Cache.refetch) : unchanged;
