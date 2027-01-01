import { Option, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { TeamPage } from "../../../src/spa-contract";
import { crashView } from "../shared/crash-view";
import { rejectionAlertView } from "../shared/ui/alert-text-view";
import { selectView } from "../shared/ui/select-view";
import * as Mutation from "./mutation";
import { sectionFooterView } from "./section-view";
import { submitFormView } from "./submit-form-view";

const AssignFormProps = Schema.Struct({
  candidates: TeamPage.fields.members,
  submission: Mutation.Model,
  unassignment: Mutation.Model,
  isBlocked: Schema.Boolean,
});
type AssignFormProps = typeof AssignFormProps.Type;

const AssignFormModel = Schema.Struct({ draft: Schema.NullOr(Schema.String) });

const AssignFormMessage = UiSchema.TaggedEnum({
  Selected: { userId: Schema.String },
  Submitted: { userId: Schema.String },
  Assigned: { userId: Schema.String },
});

const AssignFormEvents = UiSchema.TaggedEnum({
  Submitted: { userId: Schema.String },
});

const AssignForm = Html.component({
  name: "AssignForm",
  props: AssignFormProps,
  model: AssignFormModel,
  message: AssignFormMessage,
  events: AssignFormEvents,
}).make({
  init: ({ props }) => ({
    draft: Option.getOrNull(Mutation.sentUserIdOf(props.submission)),
  }),
  onPropsChange: (props, previous) =>
    Mutation.sentUserIdOf(
      Mutation.savedBetween(previous.submission, props.submission),
    ).pipe(
      Option.map((userId) => AssignFormMessage.Assigned({ userId })),
      Option.getOrUndefined,
    ),
  update: {
    Selected: ($, { userId }) => $.set({ draft: userId }),
    Submitted: ($, { userId }) =>
      $.set({ draft: userId }).emit(AssignFormEvents.Submitted({ userId })),
    Assigned: ($, { userId }) =>
      $.model.draft === userId ? $.set({ draft: null }) : $,
  },
  view: (h, { draft }) => {
    const { candidates, submission, unassignment, isBlocked } = h.props;
    const rejection = rejectionAlertView(h, unassignment);
    const assignee =
      candidates.find(({ userId }) => userId === draft) ?? candidates[0];
    if (rejection === undefined && assignee === undefined) {
      return h.text("");
    }
    return sectionFooterView(
      h,
      rejection,
      assignee !== undefined &&
        submitFormView(h, {
          control: selectView(h, {
            id: "assignee",
            label: "割り当てるメンバー",
            value: assignee.userId,
            options: candidates.map(({ userId, name }) => ({
              value: userId,
              label: name,
            })),
            onChange: (userId) => AssignFormMessage.Selected({ userId }),
            look: "field",
          }),
          submitLabel: "割り当てる",
          submission,
          isBlocked,
          onSubmit: AssignFormMessage.Submitted({ userId: assignee.userId }),
        }),
    );
  },
});

export const assignFormView = <M>(
  h: Html.H<M>,
  { onSubmit, ...props }: AssignFormProps & { onSubmit: (userId: string) => M },
) =>
  AssignForm(h, {
    props,
    onEmit: ({ userId }) => onSubmit(userId),
    fallback: (failure) => crashView(failure, h),
  });
