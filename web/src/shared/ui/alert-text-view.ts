import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Submission } from "../submission";

export const rejectionAlertView = <M>(
  h: Html.H<M>,
  submission: Submission,
): View.Element<M> | undefined =>
  Submission.is("Rejected")(submission)
    ? View.build(
        h.p
          .key("rejection-alert")
          .attr("role", "alert")
          .class("text-sm text-destructive"),
        [submission.message],
      )
    : undefined;
