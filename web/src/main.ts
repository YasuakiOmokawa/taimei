import "@fontsource-variable/inter";
import "@fontsource/lusitana/400.css";
import "./index.css";
import {
  type Application,
  applicationForPath,
} from "./app/application-for-path";
import { CRASH_MESSAGE, CRASH_STYLE } from "./shared/crash-message";

const APPLICATIONS = {
  public: () =>
    import("./app/public/entry").then(
      ({ startedUntilFailure }) => startedUntilFailure,
    ),
  dashboard: () =>
    import("./app/dashboard/entry").then(
      ({ startedUntilFailure }) => startedUntilFailure,
    ),
} satisfies Record<Application, () => Promise<unknown>>;

const showCrashInEmptyRoot = () => {
  const root = document.getElementById("root");
  if (root === null || root.hasChildNodes()) {
    return;
  }
  const alert = document.createElement("div");
  alert.setAttribute("role", "alert");
  Object.assign(alert.style, CRASH_STYLE);
  alert.textContent = CRASH_MESSAGE;
  root.replaceChildren(alert);
};

void APPLICATIONS[applicationForPath(window.location.pathname)]().catch(
  (error: unknown) => {
    showCrashInEmptyRoot();
    throw error;
  },
);
