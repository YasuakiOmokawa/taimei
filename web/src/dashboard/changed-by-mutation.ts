import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { SkillLevel } from "../../../src/spa-contract";

export const ChangedByMutation = UiSchema.TaggedEnum({
  TeamCreated: { teamId: Schema.String },
  Team: { teamId: Schema.String },
  TeamDeleted: { teamId: Schema.String },
  MyLevels: {
    teamId: Schema.String,
    myUserId: Schema.String,
    entries: Schema.Array(SkillLevel),
  },
});
export type ChangedByMutation = typeof ChangedByMutation.Type;
