import "@fontsource-variable/inter";
import "@fontsource/lusitana/400.css";
import "./index.css";
import {
  type Application,
  applicationForPath,
} from "./app/application-for-path";
import { type Start, startFlagged } from "./app/application-start";
import { CRASH_MESSAGE, CRASH_STYLE } from "./shared/crash-message";

const APPLICATIONS = {
  public: () =>
    import("./app/public/entry").then(
      ({ startedUntilFailure }) => startedUntilFailure,
    ),
  dashboard: () =>
    startFlagged({
      flag: "effect_ui_dashboard",
      preloadShared: () => import("./shared/spa-http-client"),
      released: () =>
        import("./app/dashboard/entry").then(
          ({ startedUntilFailure }) => startedUntilFailure,
        ),
      unreleased: () => import("../foldkit/app/dashboard/entry"),
    }),
} satisfies Record<Application, Start>;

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
