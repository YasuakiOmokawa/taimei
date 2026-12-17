import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import { Effect, Match } from "effect";
import {
  boundSecretsOf,
  bundleMainOf,
  type DefinitionEnvBindings,
  type DurableObjectBindingName,
  entryOf,
  parseAccountId,
  STATE_STORE_WORKER_NAME,
  type StageConfig,
  serviceBindingsOf,
  stageOf,
  WORKER_OBSERVABILITY,
} from "./stages";
import { readWorkerRuntime } from "./wrangler-config";

const productionWorkerRuntime = readWorkerRuntime();

const durableObjectOf = (bindingName: DurableObjectBindingName) => {
  const declared = productionWorkerRuntime.durable_objects.bindings.find(
    ({ name }) => name === bindingName,
  );
  if (declared)
    return Cloudflare.DurableObject(declared.class_name, {
      className: declared.class_name,
    });
  throw new Error(
    `wrangler.jsonc の durable_objects に binding ${bindingName} が無い`,
  );
};

const durableObjects = {
  COMPANY_TEAM_LIST: durableObjectOf("COMPANY_TEAM_LIST"),
};

const servedAtProps = ({ servedAt, workerName }: StageConfig) =>
  Match.valueTags(servedAt, {
    customDomain: ({ domain }) => ({
      domain,
      workersDev: { enabled: false, previewsEnabled: false },
    }),
    workersDevBehindAccess: () => ({
      workersDev: { enabled: true, previewsEnabled: false },
      access: {
        name: workerName,
        previews: false,
        policies: [
          {
            decision: "allow" as const,
            include: [
              {
                cloudflareAccountMember: parseAccountId(
                  process.env.CLOUDFLARE_ACCOUNT_ID,
                ),
              },
            ],
          },
          {
            decision: "non_identity" as const,
            include: ["anyValidServiceToken" as const],
          },
        ],
      },
    }),
  });

const App = Cloudflare.Worker(
  "App",
  Effect.gen(function* () {
    const stage = stageOf(yield* Alchemy.Stage);
    return {
      name: stage.workerName,
      main: bundleMainOf(entryOf(stage)),
      bundle: false,
      assets: {
        directory: productionWorkerRuntime.assets.directory,
        runWorkerFirst: [...productionWorkerRuntime.assets.run_worker_first],
        notFoundHandling: productionWorkerRuntime.assets.not_found_handling,
      },
      compatibility: {
        date: productionWorkerRuntime.compatibility_date,
        flags: [...productionWorkerRuntime.compatibility_flags],
      },
      crons: [...productionWorkerRuntime.triggers.crons],
      observability: WORKER_OBSERVABILITY,
      ...servedAtProps(stage),
      env: {
        ...durableObjects,
        CF_VERSION_METADATA: Cloudflare.Workers.VersionMetadata(),
        HYPERDRIVE: Cloudflare.Hyperdrive.lookup("Hyperdrive", {
          name: stage.hyperdriveName,
        }),
        ...stage.vars,
      } satisfies DefinitionEnvBindings,
    };
  }),
);

export default Alchemy.Stack(
  "Taimei",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state({ workerName: STATE_STORE_WORKER_NAME }),
  },
  Effect.gen(function* () {
    const stage = stageOf(yield* Alchemy.Stage);
    const worker = yield* App;
    yield* Match.valueTags(stage.servedAt, {
      customDomain: () => Effect.void,
      workersDevBehindAccess: () =>
        Effect.gen(function* () {
          const store = yield* Cloudflare.SecretsStore.Store("Secrets");
          for (const name of boundSecretsOf(stage)) {
            yield* worker.bind(name, {
              bindings: [
                {
                  type: "secrets_store_secret",
                  name,
                  secretName: name,
                  storeId: store.storeId,
                },
              ],
            });
          }
        }),
    });
    for (const binding of Object.values(serviceBindingsOf(stage))) {
      yield* worker.bind(binding.name, { bindings: [binding] });
    }
    return { url: worker.url.as<string>() };
  }),
);
