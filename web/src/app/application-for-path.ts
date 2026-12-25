export type Application = "public" | "dashboard";

const isDashboardPath = (pathname: string) =>
  pathname === "/dashboard" || pathname.startsWith("/dashboard/");

export const applicationForPath = (pathname: string): Application =>
  isDashboardPath(pathname) ? "dashboard" : "public";
