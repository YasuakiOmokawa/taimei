import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import type { Submission } from "../shared/submission";
import { rejectionAlertView } from "../shared/ui/alert-text-view";
import { submittingButtonView } from "../shared/ui/button-view";

export const submitFormView = <M>(
  h: Html.H<M>,
  config: Readonly<{
    control: View.Element<M>;
    submitLabel: string;
    submission: Submission;
    isBlocked: boolean;
    onSubmit: M;
  }>,
) =>
  h.form
    .class("space-y-1")
    .on("submit", () => (config.isBlocked ? undefined : config.onSubmit))
    .children(
      h.div.class("flex flex-wrap items-center gap-2").children(
        config.control,
        submittingButtonView(h, {
          look: "primarySmall",
          type: "submit",
          label: config.submitLabel,
          submission: config.submission,
          isBlocked: config.isBlocked,
        }),
      ),
      rejectionAlertView(h, config.submission),
    );
