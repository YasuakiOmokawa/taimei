import { type BrowserContext, test as base } from "@playwright/test";
import type { createUser } from "./testing-auth";

type SignedInUser = Awaited<ReturnType<typeof createUser>>;

export { expect } from "@playwright/test";

export type SignIn = (user: SignedInUser) => Promise<BrowserContext>;

type SignInArgs = { signIn: SignIn };

export const test = base.extend<SignInArgs>({
  signIn: async ({ browser }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async (user) => {
      const context = await browser.newContext();
      const response = await context.request.get(user.loginUrl, {
        maxRedirects: 0,
      });
      if (response.status() !== 302) {
        await context.close();
        throw new Error(`ログイン URL が ${response.status()}`);
      }
      contexts.push(context);
      return context;
    });
    await Promise.all(contexts.map((context) => context.close()));
  },
});
