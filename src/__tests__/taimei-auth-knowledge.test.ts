import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { describe, expect, it } from "vitest";

const linesMatching = (path: string, terms: RegExp) =>
  readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => terms.test(line));

const SDK_WIRE_TERMS =
  /RESULT_|ROLE_|sessionToken|session_token|defaultCompanyId|currentRole|Connect-|X-Service-Key|CheckMemberships|companyActive|[Cc]ompanyActivationStatus|Response\.json|TextDecoder|\/rpc\b/;

describe("auth を偽にする試験", () => {
  it.each([
    "src/__tests__/app.test.ts",
    "src/__tests__/auth.test.ts",
    "src/__tests__/worker.test.ts",
  ])(
    "%s は、SDK の通信の形 (RPC 名・proto の JSON・Connect の header・cookie の名前) と、契約に合う応答の Response.json を書かない (契約に合う応答は契約から組んだ偽の auth ホストが作り、手で書くのは契約に合わない応答だけ。通信の互換は taimei-auth の CI と e2e が守る)",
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

const scannedPathsAndManifest = [...scannedPaths, "package.json"];

const TAIMEI_AUTH_KEY_TERMS = /SERVICE_KEY=|TAIMEI_AUTH_(?:SERVICE_KEY|SECRET)/;

const INSTALLED_FILE_PATH =
  /node_modules\/@taimei-code\/[\w.-]+\/[\w./-]*[\w/]/g;

it.each(scannedPathsAndManifest)(
  "%s が指す taimei-auth の package の file は、入っている版にある (版上げで file が消えるか移ると、起動と試験が file を見失う。SDK は 7.0.0 から testing の dir を配らない)",
  (path) => {
    const missing = [
      ...readFileSync(path, "utf8").matchAll(INSTALLED_FILE_PATH),
    ]
      .map(([installedPath]) => installedPath)
      .filter((installedPath) => !existsSync(installedPath));
    expect(missing).toEqual([]);
  },
);

const SDK_NAME = "@taimei-code/auth-client";
const NON_PRODUCTION_NAME = "@taimei-code/auth-client-non-production";
const NON_PRODUCTION_PACKAGE = `node_modules/${NON_PRODUCTION_NAME}`;
const NON_PRODUCTION_SERVICE_KEY_FILE = `${NON_PRODUCTION_PACKAGE}/service-key.env`;

type ResolvedService = {
  environment?: Record<string, string | null>;
  networks?: Record<string, { aliases?: string[] } | null>;
  ports?: { published: string; target: number }[];
};

const composeConfigs = new Map<string, string>();

const resolvedCompose = <Service = ResolvedService>(
  files: readonly string[],
  ...flags: string[]
) => {
  const args = [
    "compose",
    ...files.flatMap((file) => ["-f", file]),
    "config",
    "--format",
    "json",
    ...flags,
  ];
  const key = args.join("\0");
  const config =
    composeConfigs.get(key) ??
    execFileSync("docker", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  composeConfigs.set(key, config);
  return JSON.parse(config) as {
    services: Record<string, Service>;
    networks?: Record<string, { external?: boolean }>;
  };
};

const resolvedServiceKeys = (composeFile: string, appService: string) => {
  const { services } = resolvedCompose([composeFile]);
  return {
    app: services[appService]?.environment?.AUTH_SERVICE_KEY,
    auth: services["taimei-auth"]?.environment?.AUTH_SERVICE_KEY,
  };
};

const envFilesOf = (files: readonly string[], service: string) =>
  resolvedCompose<{ env_file?: { path: string }[] }>(
    files,
    "--no-interpolate",
  ).services[service]?.env_file?.map(({ path }) => path) ?? [];

it.each([
  ["docker-compose.yml", "application"],
  ["docker-compose.e2e.yml", "e2e-application"],
])(
  "%s の %s と taimei-auth は、本番以外の package の service-key.env の service key を使う (版上げで auth の key が変わっても、app の key が食い違って RPC が 401 にならない)",
  (composeFile, appService) => {
    const serviceKey = parseEnv(
      readFileSync(NON_PRODUCTION_SERVICE_KEY_FILE, "utf8"),
    ).AUTH_SERVICE_KEY;
    expect(serviceKey).toBeTruthy();
    expect(envFilesOf([composeFile], appService)).toContainEqual(
      expect.stringContaining(NON_PRODUCTION_SERVICE_KEY_FILE),
    );
    expect(resolvedServiceKeys(composeFile, appService)).toEqual({
      app: serviceKey,
      auth: serviceKey,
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

it("e2e の container は、root の本番以外の package を read-only で mount する (e2e の package に足さず root と同じ版を使う。試験 API の client は本番以外の package が配る)", () => {
  const volumes =
    resolvedCompose<{
      volumes?: { source: string; target: string; read_only?: boolean }[];
    }>(["docker-compose.e2e.yml"]).services.e2e?.volumes ?? [];
  expect(volumes).toContainEqual(
    expect.objectContaining({
      source: expect.stringMatching(
        new RegExp(`/node_modules/${NON_PRODUCTION_NAME}$`),
      ),
      target: `/app/node_modules/${NON_PRODUCTION_NAME}`,
      read_only: true,
    }),
  );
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

it.each(scannedPathsAndManifest)(
  "%s は、taimei-auth の service key と試験の環境の secret を書かない (service key は本番以外の package の service-key.env が持ち、断片は TAIMEI_AUTH_SERVICE_KEY を読まない。secret は断片の既定値が持つ)",
  (path) => {
    expect(linesMatching(path, TAIMEI_AUTH_KEY_TERMS)).toEqual([]);
  },
);

const NON_PRODUCTION_DEVELOPMENT_OVERLAY = `${NON_PRODUCTION_PACKAGE}/compose.development.yml`;
const NON_PRODUCTION_DEVELOPMENT_ENVIRONMENT_FILE = `${NON_PRODUCTION_PACKAGE}/development-environment.env`;

const DEVELOPMENT_ENVIRONMENT = parseEnv(
  readFileSync(NON_PRODUCTION_DEVELOPMENT_ENVIRONMENT_FILE, "utf8"),
);

const manifest = JSON.parse(readFileSync("package.json", "utf8")) as {
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
};

const connectingScript = () => {
  const entries = Object.entries(manifest.scripts).filter(([, command]) =>
    command.includes(NON_PRODUCTION_DEVELOPMENT_OVERLAY),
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

  it("taimei の app の environment に本番以外の package の開発環境の file と同じ名前の変数を書かない (environment は env_file に勝ち、開発環境が値を変えても file の値が使われず気づけない)", () => {
    const { composeFiles } = connectingScript();
    const environment =
      resolvedCompose<{
        environment?: string[] | Record<string, string | null>;
      }>(composeFiles, "--no-interpolate").services.application?.environment ??
      {};
    const names = Array.isArray(environment)
      ? environment.map((entry) => entry.split("=")[0] ?? "")
      : Object.keys(environment);
    expect(names.filter((name) => name in DEVELOPMENT_ENVIRONMENT)).toEqual([]);
    expect(envFilesOf(composeFiles, "application")).toContainEqual(
      expect.stringContaining(NON_PRODUCTION_DEVELOPMENT_ENVIRONMENT_FILE),
    );
  });

  it("taimei の app は、いつもの起動と同じ環境に本番以外の package の開発環境の file の値を重ねて動き、browser を移す auth の URL も開発環境の auth ホストになる", () => {
    const usual = resolvedCompose(["docker-compose.yml"]).services.application;
    const connected = resolvedCompose(connectingScript().composeFiles).services
      .application;
    expect(connected?.environment).toEqual({
      ...usual?.environment,
      ...DEVELOPMENT_ENVIRONMENT,
      AUTH_URL: DEVELOPMENT_ENVIRONMENT.AUTH_SERVICE_URL,
    });
  });

  it("taimei の app の公開 port・待ち受けの port・host 名と、taimei-auth の host 名・port は、本番以外の package の開発環境の file の値と同じである (開発環境は file の固定の値で動き taimei が渡した値を使わないので、食い違うと cookie が届かないか origin を拒まれてつなげない)", () => {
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

it("本番以外の package は SDK と同じ版に固定する (試験の環境と本番の client を同じ版で動かすため)", () => {
  const sdk = manifest.dependencies[SDK_NAME];
  expect(sdk).toMatch(/^\d+\.\d+\.\d+$/);
  expect(manifest.devDependencies[NON_PRODUCTION_NAME]).toBe(sdk);
});

it("本番以外の package は実行時に SDK を import しない (e2e の container は SDK を mount しないので、読むと試験 API の client が module を見失う)", () => {
  const dist = `${NON_PRODUCTION_PACKAGE}/dist`;
  const runtimeFiles = readdirSync(dist, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".js"))
    .map((file) => `${dist}/${file}`);
  expect(runtimeFiles).not.toEqual([]);
  expect(
    runtimeFiles.flatMap((file) =>
      linesMatching(file, /["']@taimei-code\/auth-client(?:\/[^"']*)?["']/),
    ),
  ).toEqual([]);
});

const dependabot = readFileSync(".github/dependabot.yml", "utf8");

const quotedNames = (block = "") =>
  [...block.matchAll(/"([^"]+)"/g)].map(([, name]) => name);

it("Dependabot の bun の最初の group は SDK と本番以外の package だけを上げる (Dependabot は最初に合った group に入れるので、devDependency の group より後ろだと本番以外の package だけが別の PR で上がり、版がずれる)", () => {
  expect(
    quotedNames(
      dependabot.match(
        /^ {4}groups:\n {6}\S+:\n {8}patterns:\n((?: {10}- "[^"]+"\n)+)/m,
      )?.[1],
    ),
  ).toEqual([SDK_NAME, NON_PRODUCTION_NAME]);
});

it("Dependabot の cooldown の除外は、minimumReleaseAge の例外と同じ SDK と本番以外の package である (Dependabot は bunfig.toml を読まないので、片方だけ 7 日待つと 2 つの版がずれる)", () => {
  expect(
    quotedNames(
      dependabot.match(/^ {6}exclude:\n((?: {8}- "[^"]+"\n)+)/m)?.[1],
    ),
  ).toEqual([SDK_NAME, NON_PRODUCTION_NAME]);
});

it("ADR-0009 は、taimei-auth の版を固定する場所が本番以外の package を含めて 2 つになったことを追記している", () => {
  expect(
    readFileSync("docs/adr/0009-pin-taimei-auth-by-sdk-version.md", "utf8"),
  ).toContain(NON_PRODUCTION_NAME);
});
