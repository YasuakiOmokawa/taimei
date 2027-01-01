import { Option, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { crashView } from "../shared/crash-view";
import { inputView } from "../shared/ui/input-view";
import * as Mutation from "./mutation";
import { submitFormView } from "./submit-form-view";

const NameFormProps = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  submitLabel: Schema.String,
  saved: Schema.NullOr(Schema.String),
  submission: Mutation.Model,
  isBlocked: Schema.Boolean,
});
type NameFormProps = typeof NameFormProps.Type;

const NameFormModel = Schema.Struct({ draft: Schema.NullOr(Schema.String) });

const NameFormMessage = UiSchema.TaggedEnum({
  Edited: { value: Schema.String },
  Submitted: {},
  ChangedSaved: {},
  Added: { name: Schema.String },
});

const NameFormEvents = UiSchema.TaggedEnum({
  Submitted: { name: Schema.String },
});

const shownNameOf = (
  { saved }: NameFormProps,
  { draft }: typeof NameFormModel.Type,
) => draft ?? saved ?? "";

const NameForm = Html.component({
  name: "NameForm",
  props: NameFormProps,
  model: NameFormModel,
  message: NameFormMessage,
  events: NameFormEvents,
}).make({
  init: ({ props }) => ({
    draft: Option.getOrNull(Mutation.sentNameOf(props.submission)),
  }),
  onPropsChange: (props, previous) => {
    if (props.saved !== previous.saved) {
      return NameFormMessage.ChangedSaved();
    }
    const added = Mutation.sentNameOf(
      Mutation.savedBetween(previous.submission, props.submission),
    );
    return props.saved === null && Option.isSome(added)
      ? NameFormMessage.Added({ name: added.value })
      : undefined;
  },
  update: {
    Edited: ($, { value }) => $.set({ draft: value }),
    Submitted: ($) =>
      $.emit(NameFormEvents.Submitted({ name: shownNameOf($.props, $.model) })),
    ChangedSaved: ($) => $.set({ draft: null }),
    Added: ($, { name }) =>
      $.model.draft === name ? $.set({ draft: null }) : $,
  },
  view: (h, model) =>
    submitFormView(h, {
      control: inputView(h, {
        id: h.props.id,
        label: h.props.label,
        value: shownNameOf(h.props, model),
        onInput: (value) => NameFormMessage.Edited({ value }),
      }),
      submitLabel: h.props.submitLabel,
      submission: h.props.submission,
      isBlocked: h.props.isBlocked,
      onSubmit: NameFormMessage.Submitted(),
    }),
});

export const nameFormView = <M>(
  h: Html.H<M>,
  { onSubmit, ...props }: NameFormProps & { onSubmit: (name: string) => M },
) =>
  NameForm(h, {
    key: props.id,
    props,
    onEmit: ({ name }) => onSubmit(name),
    fallback: (failure) => crashView(failure, h),
  });
