import { onTestFinished, vi } from "vitest";
import { sendErrorReportsTo } from "@/src/lib/report-error";
import { TeamListStore } from "../team-list-store";
import { sqliteStorage } from "./sqlite-storage";

export const WORKER_VERSION = "v1";

export const emptyTeamListStore = () => new TeamListStore(sqliteStorage());

export const captureReports = () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const send = vi.fn();
  sendErrorReportsTo(send);
  onTestFinished(() => {
    sendErrorReportsTo(() => {});
    vi.restoreAllMocks();
  });
  return send;
};
