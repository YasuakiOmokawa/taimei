import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { describe, expect, it } from "vitest";

const linesMatching = (path: string, terms: RegExp) =>
  readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => terms.test(line));

const SDK_WIRE_TERMS =
  /RESULT_|ROLE_|sessionToken|session_token|defaultCompanyId|currentRole|Connect-|X-Service-Key|CheckMemberships|companyActive|[Cc]ompanyActivationStatus|memberUserIds|Response\.json|TextDecoder|\/rpc\b/;

describe("auth を偽にする試験", () => {
  it.each([
    "src/__tests__/app.test.ts",
    "src/__tests__/auth.test.ts",
    "src/__tests__/worker.test.ts",
  ])(
    "%s は、SDK の通信の形 (RPC 名・proto の JSON・Connect の header・cookie の名前) を書かない (SDK の通信の互換は taimei-auth の CI と e2e が守る)",
    (path) => {
      expect(linesMatching(path, SDK_WIRE_TERMS)).toEqual([]);
    },
  );
});

const TAIMEI_AUTH_INTERNAL_TERMS =
  /service_name|redirect_url|reason=|\/auth\/error|\/auth\/signup\/|AUTH_URL\}\/|"\/account|5 \* 60|300_000|\/rpc\b|\/api\/auth\/|\/api\/account\/|\/testing\/v1|auth-schema|verification|session_token|db:migrate|src\/index\.ts|testing\/server\.ts|target: dev|\bAUTH_COOKIE_DOMAIN|\bAUTH_TRUSTED_ORIGINS|\bAUTH_SECRET|\bAPP_ENV|\bAPP_NAME|MFA_TOTP|\bAUTH_DATABASE_URL|auth-postgres|cmp_|taimei-network|\.\.\/taimei-auth/;

const scannedPaths = execFileSync(
  "git",
  [
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
    "src",
    "db",
    "e2e",
    "scripts",
    "testing",
    "docker-compose*.yml",
    "README.md",
    ".github",
  ],
  { encoding: "utf8" },
)
  .split("\0")
  .filter(
    (path) =>
      existsSync(path) &&
      path !== "src/__tests__/taimei-auth-knowledge.test.ts",
  );

const SDK_SERVICE_KEY_FILE =
  "node_modules/@taimei-code/auth-client/testing/service-key.env";

type ResolvedService = {
  environment?: Record<string, string | null>;
  networks?: Record<string, { aliases?: string[] } | null>;
  ports?: { published: string; target: number }[];
};

const resolvedCompose = <Service = ResolvedService>(
  files: readonly string[],
  ...flags: string[]
) =>
  JSON.parse(
    execFileSync(
      "docker",
      [
        "compose",
        ...files.flatMap((file) => ["-f", file]),
        "config",
        "--format",
        "json",
        ...flags,
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ),
  ) as {
    services: Record<string, Service>;
    networks?: Record<string, { external?: boolean }>;
  };

const resolvedServiceKeys = (composeFile: string, appService: string) => {
  const { services } = resolvedCompose([composeFile]);
  return {
    app: services[appService]?.environment?.AUTH_SERVICE_KEY,
    auth: services["taimei-auth"]?.environment?.AUTH_SERVICE_KEY,
  };
};

it.each([
  ["docker-compose.yml", "application"],
  ["docker-compose.e2e.yml", "e2e-application"],
])(
  "%s の %s と taimei-auth は、SDK に同梱された testing/service-key.env の service key を使う (SDK の版上げで auth の key が変わっても、app の key が食い違って RPC が 401 にならない)",
  (composeFile, appService) => {
    const sdkKey = parseEnv(
      readFileSync(SDK_SERVICE_KEY_FILE, "utf8"),
    ).AUTH_SERVICE_KEY;
    expect(sdkKey).toBeTruthy();
    expect(resolvedServiceKeys(composeFile, appService)).toEqual({
      app: sdkKey,
      auth: sdkKey,
    });
  },
);

it.each(["docker-compose.taimei-auth-port.yml", "scripts/qa-serve.sh"])(
  "%s は、断片の taimei-auth を host の loopback だけに開く (試験用の server は OWNER の session を作れるので LAN に開かない)",
  (path) => {
    const published = linesMatching(path, /^\s*- "[^"]*:3100"$/);
    expect(published).not.toEqual([]);
    expect(
      published.filter((line) => !/^\s*- "127\.0\.0\.1:/.test(line)),
    ).toEqual([]);
  },
);

it("e2e のブラウザは taimei の host だけを compose の service に向け、taimei-auth を含むほかの host を引けない (taimei の試験が taimei-auth の画面に依存しないため。taimei-auth に届くのは Worker の RPC と、Node の試験 API とログインだけ)", () => {
  const rules = [
    ...readFileSync("e2e/playwright.config.ts", "utf8").matchAll(
      /--host-resolver-rules=([^"]*)/g,
    ),
  ].flatMap(([, value = ""]) => value.split(",").map((rule) => rule.trim()));
  expect(rules).toEqual([
    "MAP app.taimei-code.localhost e2e-application",
    "MAP * ~NOTFOUND",
  ]);
});

it("手元の docker compose up は taimei-auth を host の 127.0.0.1:3100 に開き、人はブラウザで taimei-auth の画面を使える", () => {
  expect(
    resolvedCompose(["docker-compose.yml"]).services["taimei-auth"]?.ports,
  ).toContainEqual(
    expect.objectContaining({
      host_ip: "127.0.0.1",
      published: "3100",
      target: 3100,
    }),
  );
});

it.each(scannedPaths)(
  "%s は、taimei-auth の画面の URL・Magic Link の有効期限・内部の API の path・表・token の保存形式・起動の command・内部の環境変数・事業所 id の形・共有ネットワーク・sibling の clone の path を書かず、SDK の公開 API と断片の公開の設定 (TAIMEI_AUTH_*) だけを使う (taimei-auth が変えた時に SDK の版上げだけで済ませる)",
  (path) => {
    expect(linesMatching(path, TAIMEI_AUTH_INTERNAL_TERMS)).toEqual([]);
  },
);

it.each(scannedPaths)(
  "%s は、service key の値を書かず、断片が読まなくなった TAIMEI_AUTH_SERVICE_KEY も渡さない (手元と e2e の key は SDK の testing/service-key.env だけが持つ)",
  (path) => {
    expect(linesMatching(path, /SERVICE_KEY=|TAIMEI_AUTH_SERVICE_KEY/)).toEqual(
      [],
    );
  },
);

const SDK_DEVELOPMENT_OVERLAY =
  "node_modules/@taimei-code/auth-client/testing/compose.development.yml";
const SDK_DEVELOPMENT_ENVIRONMENT_FILE =
  "node_modules/@taimei-code/auth-client/testing/development-environment.env";

const DEVELOPMENT_ENVIRONMENT = parseEnv(
  readFileSync(SDK_DEVELOPMENT_ENVIRONMENT_FILE, "utf8"),
);

const connectingScript = () => {
  const scripts = (
    JSON.parse(readFileSync("package.json", "utf8")) as {
      scripts: Record<string, string>;
    }
  ).scripts;
  const entries = Object.entries(scripts).filter(([, command]) =>
    command.includes(SDK_DEVELOPMENT_OVERLAY),
  );
  expect(entries).toHaveLength(1);
  const [name, command] = entries[0] ?? ["", ""];
  return {
    name,
    composeFiles: [...command.matchAll(/-f (\S+)/g)].map(([, file]) => file),
  };
};

const joinsExternalNetwork = ({
  services,
  networks = {},
}: ReturnType<typeof resolvedCompose<ResolvedService>>) =>
  Object.keys(services["taimei-auth"]?.networks ?? {}).some(
    (network) => networks[network]?.external === true,
  );

describe("taimei-auth の開発環境につなぐ起動", () => {
  it("package.json の script で起動すると、taimei-auth は試験用の image の auth と DB を起動せず、同じ machine の開発環境の auth へ中継する", () => {
    const connected = resolvedCompose(connectingScript().composeFiles);
    expect(Object.keys(connected.services)).not.toContain(
      "taimei-auth-postgres",
    );
    expect(joinsExternalNetwork(connected)).toBe(true);
    expect(connected.services["taimei-auth"]?.ports ?? []).toEqual([]);
  });

  it("taimei の app の environment に SDK の開発環境の file と同じ名前の変数を書かない (environment は env_file に勝ち、開発環境が値を変えても file の値が使われず気づけない)", () => {
    const application = resolvedCompose<{
      environment?: string[] | Record<string, string | null>;
      env_file?: { path: string }[];
    }>(connectingScript().composeFiles, "--no-interpolate").services
      .application;
    const environment = application?.environment ?? {};
    const names = Array.isArray(environment)
      ? environment.map((entry) => entry.split("=")[0] ?? "")
      : Object.keys(environment);
    expect(names.filter((name) => name in DEVELOPMENT_ENVIRONMENT)).toEqual([]);
    expect(application?.env_file?.map(({ path }) => path)).toContainEqual(
      expect.stringContaining(SDK_DEVELOPMENT_ENVIRONMENT_FILE),
    );
  });

  it("taimei の app は、いつもの起動と同じ環境に SDK の開発環境の file の値を重ねて動き、browser を移す auth の URL も開発環境の auth ホストになる", () => {
    const usual = resolvedCompose(["docker-compose.yml"]).services.application;
    const connected = resolvedCompose(connectingScript().composeFiles).services
      .application;
    expect(connected?.environment).toEqual({
      ...usual?.environment,
      ...DEVELOPMENT_ENVIRONMENT,
      AUTH_URL: DEVELOPMENT_ENVIRONMENT.AUTH_SERVICE_URL,
    });
  });

  it("taimei の app の公開 port・待ち受けの port・host 名と、taimei-auth の host 名・port は、SDK の開発環境の file の値と同じである (開発環境は file の固定の値で動き taimei が渡した値を使わないので、食い違うと cookie が届かないか origin を拒まれてつなげない)", () => {
    const { services } = resolvedCompose(connectingScript().composeFiles);
    const consumer = new URL(
      DEVELOPMENT_ENVIRONMENT.AUTH_CONSUMER_ORIGIN ?? "",
    );
    const auth = new URL(DEVELOPMENT_ENVIRONMENT.AUTH_SERVICE_URL ?? "");
    const application = services.application;
    expect(application?.ports).toContainEqual(
      expect.objectContaining({
        published: consumer.port,
        target: Number(consumer.port),
      }),
    );
    expect(application?.environment?.PORT).toBe(consumer.port);
    expect(application?.environment?.LOCAL_UPSTREAM).toBe(consumer.host);
    expect(application?.networks?.default?.aliases).toContain(
      consumer.hostname,
    );
    expect(services["taimei-auth"]?.networks?.default?.aliases).toContain(
      auth.hostname,
    );
    expect(services["taimei-auth"]?.environment?.PORT).toBe(auth.port);
  });

  it("README は、taimei-auth の開発環境につなぐ起動の節で、その起動の script を示す", () => {
    const { name } = connectingScript();
    const section =
      readFileSync("README.md", "utf8")
        .split(/^(?=#{2,3} )/m)
        .find((part) => /^#{2,3} taimei-auth の開発環境につなぐ/.test(part)) ??
      "";
    expect(section).toContain(`bun run ${name}`);
  });

  it.each(["docker-compose.yml", "docker-compose.e2e.yml"])(
    "%s の taimei-auth は、今までどおり試験用の image の auth と DB で動く",
    (composeFile) => {
      const usual = resolvedCompose([composeFile]);
      expect(Object.keys(usual.services)).toContain("taimei-auth-postgres");
      expect(joinsExternalNetwork(usual)).toBe(false);
    },
  );
});
