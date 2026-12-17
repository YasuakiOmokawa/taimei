import type { Html, HtmlBuilder } from "foldkit/html";
import type { Submission } from "../shared/submission";
import { rejectionAlertView } from "../shared/ui/alert-text-view";
import { buttonView } from "../shared/ui/button-view";

export type FormSubmit<Message> =
  | Readonly<{ _tag: "Ready"; onSubmit: Message }>
  | Readonly<{ _tag: "Blocked"; onSubmitWhileBlocked: Message }>;

export const submitFormView = <Message>(
  config: Readonly<{
    control: Html;
    submitLabel: string;
    submission: Submission;
    submit: FormSubmit<Message>;
  }>,
  h: HtmlBuilder<Message>,
): Html =>
  h.form(
    [
      h.Class("space-y-1"),
      h.OnSubmit(
        config.submit._tag === "Blocked"
          ? config.submit.onSubmitWhileBlocked
          : config.submit.onSubmit,
      ),
    ],
    [
      h.div(
        [h.Class("flex flex-wrap items-center gap-2")],
        [
          config.control,
          buttonView(
            {
              look: "primarySmall",
              type: "submit",
              label: config.submitLabel,
              submission: config.submission,
              isBlocked: config.submit._tag === "Blocked",
            },
            h,
          ),
        ],
      ),
      ...rejectionAlertView(config.submission, h),
    ],
  );
