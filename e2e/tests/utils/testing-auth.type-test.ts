import { createUser } from "./testing-auth";

type CreateUserRequest = NonNullable<Parameters<typeof createUser>[0]>;

export const requestsWithoutHiddenOwner: CreateUserRequest[] = [
  { companies: [{ role: "OWNER" }] },
  { companies: [{ companyId: "existing", role: "MEMBER" }] },
  { companies: [{ companyId: "existing", role: "ADMIN" }] },
  { companies: [] },
  // @ts-expect-error OWNER 以外の role で作る新しい事業所には、試験 API が試験に書かれない OWNER を足す
  { companies: [{ role: "MEMBER" }] },
  // @ts-expect-error OWNER 以外の role で作る新しい事業所には、試験 API が試験に書かれない OWNER を足す
  { companies: [{ role: "ADMIN" }] },
];
