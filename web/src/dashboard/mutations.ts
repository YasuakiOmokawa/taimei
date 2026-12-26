import { HashMap, Option, Schema } from "effect";
import * as Mutation from "./mutation";

export const Mutations = Schema.HashMap(Schema.String, Mutation.Model);
export type Mutations = typeof Mutations.Type;

export type TeamMutation = Exclude<Mutation.Sent["_tag"], "CreateTeam">;

type Place =
  | Readonly<{ _tag: "CreateTeam" }>
  | Readonly<{ _tag: TeamMutation; teamId: string }>;

const keyOf = (place: Place) =>
  "teamId" in place ? `${place._tag}/${place.teamId}` : place._tag;

export const noMutations: Mutations = HashMap.empty();

export const mutationAt = (mutations: Mutations, place: Place) =>
  Option.getOrElse(HashMap.get(mutations, keyOf(place)), Mutation.init);

export const withMutationAt = (
  mutations: Mutations,
  place: Place,
  next: Mutation.Model,
): Mutations => HashMap.set(mutations, keyOf(place), next);

export const onlySubmitting = (mutations: Mutations): Mutations =>
  HashMap.filter(mutations, Mutation.Model.is("Submitting"));
