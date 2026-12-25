import {
  type BrowserContext,
  type PlaywrightTestArgs,
  type PlaywrightTestOptions,
  type PlaywrightWorkerArgs,
  type PlaywrightWorkerOptions,
  type TestInfo,
  test as untagged,
} from "@playwright/test";
import type { Tag } from "./tags";
import type { createUser } from "./testing-auth";

type SignedInUser = Awaited<ReturnType<typeof createUser>>;

export { expect } from "@playwright/test";

export type SignIn = (user: SignedInUser) => Promise<BrowserContext>;

type SignInArgs = { signIn: SignIn };

const withSignIn = untagged.extend<SignInArgs>({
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

type TestBody = (
  args: PlaywrightTestArgs &
    PlaywrightTestOptions &
    PlaywrightWorkerArgs &
    PlaywrightWorkerOptions &
    SignInArgs,
  testInfo: TestInfo,
) => Promise<void>;

type TaggedTest = Pick<typeof withSignIn, "describe" | "beforeEach"> &
  ((title: string, details: { readonly tag: Tag }, body: TestBody) => void);

export const test: TaggedTest = withSignIn;
