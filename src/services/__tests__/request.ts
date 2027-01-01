import type { CompanyId, Role } from "@taimei-code/auth-client/consumer-api";
import { onTestFinished, vi } from "vitest";
import { sendErrorReportsTo } from "@/src/lib/report-error";
import { CompanyTeamList, type TeamListOf } from "../company-team-list";
import type { RequestSession } from "../request-session";
import { TeamListStore } from "../team-list-store";
import { sqliteStorage } from "./sqlite-storage";

export const WORKER_VERSION = "v1";

export const emptyTeamListStore = () => new TeamListStore(sqliteStorage());

export const sessionIn = (
  companyId: CompanyId,
  role: Role,
): RequestSession => ({
  companyId,
  userId: "u_1",
  userName: "山田",
  role,
  companyMembers: [],
});

export const emptyTeamListOf: TeamListOf = (companyId) =>
  CompanyTeamList.from(
    { getByName: emptyTeamListStore },
    companyId,
    WORKER_VERSION,
  );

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
