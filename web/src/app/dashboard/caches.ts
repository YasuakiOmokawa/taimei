import { Array, HashMap, Option, type Result, Schema } from "effect";
import {
  Me,
  MemberList,
  TeamList,
  TeamPage,
} from "../../../../src/spa-contract";
import * as Cache from "../../dashboard/cache-slot";
import { ChangedByMutation } from "../../dashboard/changed-by-mutation";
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

const meSlot: Slot<Me> = {
  target: LoadTarget.Me(),
  read: ({ me }) => me,
  write: (caches, me) => ({ ...caches, me }),
};

const teamsSlot: Slot<TeamList> = {
  target: LoadTarget.Teams(),
  read: ({ teams }) => teams,
  write: (caches, teams) => ({ ...caches, teams }),
};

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

const membersSlot: Slot<MemberList> = {
  target: LoadTarget.Members(),
  read: ({ members }) => members,
  write: (caches, members) => ({ ...caches, members }),
};

export const teamCacheOf = (caches: Caches, teamId: string) =>
  teamSlot(teamId).read(caches);

const stepSlot =
  <Value>(
    slot: Slot<Value>,
    transition: (cached: Cache.CacheSlot<Value>) => Cache.Transition<Value>,
  ) =>
  (caches: Caches): CacheStep => {
    const cached = slot.read(caches);
    const { slot: next, load } = transition(cached);
    return {
      caches: next === cached ? caches : slot.write(caches, next),
      loads: Array.map(Array.fromOption(load), (request) => ({
        target: slot.target,
        request,
      })),
    };
  };

export type Step = (caches: Caches) => CacheStep;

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

export const reflectChange = (changed: ChangedByMutation) =>
  ChangedByMutation.match(changed, {
    TeamCreated: () => stepSlot(teamsSlot, Cache.outdate),
    Team: ({ teamId }) =>
      inOrder(
        stepSlot(teamsSlot, Cache.outdate),
        stepSlot(teamSlot(teamId), Cache.refetch),
      ),
    TeamDeleted: ({ teamId }) =>
      inOrder(
        stepSlot(teamsSlot, Cache.outdate),
        stepSlot(teamSlot(teamId), Cache.outdate),
      ),
    MyLevels: ({ teamId, myUserId, entries }) =>
      stepSlot(teamSlot(teamId), (cached) =>
        Cache.rewrite(cached, (page) => ({
          ...page,
          team: withMyLevels(page.team, myUserId, entries),
        })),
      ),
  });
