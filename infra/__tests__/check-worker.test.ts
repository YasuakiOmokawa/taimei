import { expect, it } from "vitest";
import { servingVersionIds, workerMismatches } from "../check-worker";
import type { WorkerBinding } from "../stages";

const settings = (
  bindings: WorkerBinding[],
  overrides: { workersDev?: boolean; observability?: boolean } = {},
) => ({ bindings, workersDev: false, observability: true, ...overrides });

const AUTH_URL = { name: "AUTH_URL", type: "plain_text" };
const SENTRY_DSN = { name: "SENTRY_DSN", type: "secret_text" };
const auth = (service: string, entrypoint: string | null) => ({
  name: "AUTH",
  type: "service",
  service,
  entrypoint,
});
const DECLARED_AUTH = auth("taimei-auth", "ConsumerEntrypoint");
const AUTH_NOT_LIVE =
  "AUTH (service → taimei-auth#ConsumerEntrypoint) is declared but not live";

it.each<[string, WorkerBinding[], WorkerBinding[], string[]]>([
  ["同じ設定", [AUTH_URL, DECLARED_AUTH], [AUTH_URL, DECLARED_AUTH], []],
  [
    "取り込みで alchemy が足す ALCHEMY_ の binding",
    [AUTH_URL, { name: "ALCHEMY_STACK", type: "plain_text" }],
    [AUTH_URL],
    [],
  ],
  [
    "名前が同じで種類が違う binding",
    [{ name: "SENTRY_DSN", type: "secrets_store_secret" }],
    [SENTRY_DSN],
    [
      "SENTRY_DSN (secrets_store_secret) is live but not declared",
      "SENTRY_DSN (secret_text) is declared but not live",
    ],
  ],
  [
    "entrypoint の無い auth (auth ホストの default の入口は契約に応えず、全ての要求が 401 になる)",
    [auth("taimei-auth", null)],
    [DECLARED_AUTH],
    ["AUTH (service → taimei-auth) is live but not declared", AUTH_NOT_LIVE],
  ],
  [
    "entrypoint の名前が同じで別の Worker を指す auth",
    [auth("taimei-auth-staging", "ConsumerEntrypoint")],
    [DECLARED_AUTH],
    [
      "AUTH (service → taimei-auth-staging#ConsumerEntrypoint) is live but not declared",
      AUTH_NOT_LIVE,
    ],
  ],
])(
  "Worker の今の設定と定義の期待を比べると、%sは決まった差だけを返す",
  (_, live, declared, mismatches) => {
    expect(workerMismatches(settings(live), settings(declared))).toEqual(
      mismatches,
    );
  },
);

it("workers.dev と observability の違いを報告する", () => {
  expect(
    workerMismatches(
      settings([], { workersDev: true, observability: false }),
      settings([]),
    ),
  ).toEqual([
    "workers.dev is true but declared false",
    "observability is false but declared true",
  ]);
});

it("比べるのは最新の deployment に入っている version のすべてで、deployment が無ければ失敗する (settings は最新の upload しか返さない)", () => {
  expect(
    servingVersionIds([
      { versions: [{ version_id: "new" }, { version_id: "current" }] },
      { versions: [{ version_id: "old" }] },
    ]),
  ).toEqual(["new", "current"]);
  expect(() => servingVersionIds([])).toThrow("deployment が無い");
});
