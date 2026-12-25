import { HashMap, Option, Schema } from "effect";
import * as Mutation from "../../dashboard/mutation";

export const Mutations = Schema.HashMap(Schema.String, Mutation.Model);
export type Mutations = typeof Mutations.Type;

type Place = Readonly<{ _tag: Mutation.Sent["_tag"]; teamId?: string }>;

const keyOf = ({ _tag, teamId = "" }: Place) => `${_tag}/${teamId}`;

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

export const teamMutationsAt = (mutations: Mutations, teamId: string) => {
  const at = (_tag: Mutation.Sent["_tag"]) =>
    mutationAt(mutations, { _tag, teamId });
  return {
    SaveMyLevels: at("SaveMyLevels"),
    RenameTeam: at("RenameTeam"),
    AddSkill: at("AddSkill"),
    AssignMember: at("AssignMember"),
    RemoveSkill: at("RemoveSkill"),
    UnassignMember: at("UnassignMember"),
    DeleteTeam: at("DeleteTeam"),
  };
};
