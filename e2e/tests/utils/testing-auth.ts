import type { Browser } from "@playwright/test";
// biome-ignore-start lint/style/noRestrictedImports: e2e は試験 API で利用者を作る
import {
  createTestingClient,
  type SetCurrentCompanyRequest,
  type SignedInUser,
  type SignedInUserRequest,
} from "@taimei-code/auth-client-non-production";

// biome-ignore-end lint/style/noRestrictedImports: e2e は試験 API で利用者を作る

const APP_BASE_URL =
  process.env.APP_BASE_URL ?? "http://app.taimei-code.localhost:3001";
export const AUTH_BASE_URL =
  process.env.AUTH_BASE_URL ?? "http://auth.taimei-code.localhost:3100";
export const AFTER_SIGN_IN_URL = `${APP_BASE_URL}/auth/after-signin`;

const testing = createTestingClient(AUTH_BASE_URL);

export const setCurrentCompany = (request: SetCurrentCompanyRequest) =>
  testing.setCurrentCompany(request);

type CompanyOfRequest = SignedInUserRequest["companies"][number];
type Membership =
  | (Exclude<CompanyOfRequest, { companyId: string }> & { role: "OWNER" })
  | Extract<CompanyOfRequest, { companyId: string }>;

export const createUser = ({
  companies = [{ role: "OWNER" }],
  name,
}: {
  companies?: readonly Membership[];
  name?: string;
} = {}) =>
  testing.createSignedInUser({
    name,
    companies,
    returnTo: AFTER_SIGN_IN_URL,
  });

export const companyOfNewOwner = async () => (await createUser()).companyIds[0];

export const signIn = async (browser: Browser, user: SignedInUser) => {
  const context = await browser.newContext();
  const response = await context.request.get(user.loginUrl, {
    maxRedirects: 0,
  });
  if (response.status() !== 302) {
    await context.close();
    throw new Error(`ログイン URL が ${response.status()}`);
  }
  return context;
};
