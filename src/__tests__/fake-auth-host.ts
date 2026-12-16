import { ConsumerApi } from "@taimei-code/auth-client/consumer-api";
import { Effect, Layer } from "effect";
// biome-ignore lint/style/noRestrictedImports: 試験の auth ホストは、通信の形を手で書かずに契約から組む
import { HttpRouter, HttpServer } from "effect/http";
import {
  type HttpApi,
  HttpApiBuilder,
  type HttpApiEndpoint,
  type HttpApiGroup,
} from "effect/http-api";
import { onTestFinished, vi } from "vitest";

type ConsumerEndpoints =
  typeof ConsumerApi extends HttpApi.HttpApi<string, infer Groups>
    ? HttpApiGroup.Endpoints<Groups>
    : never;

type EndpointName = HttpApiEndpoint.Identifier<ConsumerEndpoints>;

type Answer<Endpoint> = (
  request: HttpApiEndpoint.Request<Endpoint>,
) =>
  | HttpApiEndpoint.Success<Endpoint>["Type"]
  | Effect.Effect<
      HttpApiEndpoint.Success<Endpoint>["Type"],
      HttpApiEndpoint.Error<Endpoint>["Type"]
    >;

export const unreachable: unique symbol = Symbol("unreachable");

type Answers = {
  readonly [Name in EndpointName]:
    | Answer<Extract<ConsumerEndpoints, { readonly identifier: Name }>>
    | typeof unreachable;
};

export const fakeAuthHost = (answers: Answers) => {
  const unexpected: EndpointName[] = [];
  const answering =
    <Name extends EndpointName>(name: Name) =>
    (
      request: HttpApiEndpoint.Request<
        Extract<ConsumerEndpoints, { readonly identifier: Name }>
      >,
    ) => {
      const answer = answers[name];
      if (answer === unreachable) {
        unexpected.push(name);
        return Effect.die(name);
      }
      const result = answer(request);
      return Effect.isEffect(result) ? result : Effect.succeed(result);
    };
  const live = HttpApiBuilder.layer(ConsumerApi).pipe(
    Layer.provide(
      HttpApiBuilder.group(ConsumerApi, "consumer", (handlers) =>
        handlers
          .handle("session", answering("session"))
          .handle("checkMemberships", answering("checkMemberships")),
      ),
    ),
    Layer.provide(HttpServer.layerServices),
  );
  const { handler, dispose } = HttpRouter.toWebHandler(live, {
    disableLogger: true,
  });
  onTestFinished(async () => {
    await dispose();
    if (unexpected.length > 0)
      throw new Error(
        `偽の auth ホストに、unreachable とした問い合わせが届いた: ${unexpected.join(", ")}`,
      );
  });
  return vi.fn<typeof fetch>((input, init) =>
    handler(new Request(input, init)),
  );
};

export const respondingWith = (respond: () => Response) =>
  vi.fn<typeof fetch>(async () => respond());

export const failingWith = (status: number) =>
  respondingWith(() => new Response(null, { status }));

export const outsideContract = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
  });
