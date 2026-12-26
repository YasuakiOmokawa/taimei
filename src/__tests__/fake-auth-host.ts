import {
  type CompanyId,
  ConsumerApi,
  type MembershipAnswer,
  type SessionAnswer,
} from "@taimei-code/auth-client/consumer-api";
import { Effect, Layer } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import {
  HttpApiBuilder,
  type HttpApiEndpoint,
  type HttpApiGroup,
} from "effect/http-api";
import { onTestFinished, vi } from "vitest";

type ConsumerEndpoints = HttpApiGroup.Endpoints<
  typeof ConsumerApi.groups.consumer
>;

type Answers = {
  readonly [Endpoint in ConsumerEndpoints as HttpApiEndpoint.Identifier<Endpoint>]: (
    request: HttpApiEndpoint.Request<Endpoint>,
  ) => Effect.Effect<
    HttpApiEndpoint.Success<Endpoint>["Type"],
    HttpApiEndpoint.Error<Endpoint>["Type"]
  >;
};

export const fakeAuthHost = (answers: Partial<Answers>) => {
  const unexpected: string[] = [];
  const unreachable = (name: string) => () => {
    unexpected.push(name);
    return Effect.die(name);
  };
  const live = HttpApiBuilder.layer(ConsumerApi).pipe(
    Layer.provide(
      HttpApiBuilder.group(ConsumerApi, "consumer", (group) =>
        group.handleAll({
          session: unreachable("session"),
          checkMemberships: unreachable("checkMemberships"),
          ...answers,
        }),
      ),
    ),
    Layer.provide(HttpServer.layerServices),
  );
  const { handler, dispose } = HttpRouter.toWebHandler(live, {
    disableLogger: true,
  });
  onTestFinished(async () => {
    await dispose();
    if (unexpected.length > 0) {
      throw new Error(
        `偽の auth ホストに、答えを決めていない問い合わせが届いた: ${unexpected.join(", ")}`,
      );
    }
  });
  return vi.fn<typeof fetch>((input, init) =>
    handler(new Request(input, init)),
  );
};

export const sessionAnswerOf = (companyId: CompanyId): SessionAnswer => ({
  user: { id: "u_1", name: "山田 花子" },
  currentCompany: { companyId, role: "ADMIN" },
  members: [
    { userId: "u_1", name: "山田 花子", email: "h@example.com", role: "ADMIN" },
  ],
  justSignedUp: false,
});

export const signedInHost = (answer: SessionAnswer) =>
  fakeAuthHost({ session: () => Effect.succeed(answer) });

export const membershipAnsweringHost = (
  respond: (userIds: readonly string[]) => MembershipAnswer,
) => {
  const sent: (readonly string[])[] = [];
  const fetch = fakeAuthHost({
    checkMemberships: ({ payload: { userIds } }) => {
      sent.push(userIds);
      return Effect.succeed(respond(userIds));
    },
  });
  return { fetch, sent };
};

export const respondingWith = (respond: () => Response) =>
  vi.fn<typeof fetch>(async () => respond());

export const failingWith = (status: number) =>
  respondingWith(() => new Response(null, { status }));

export const outsideContract = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
  });
