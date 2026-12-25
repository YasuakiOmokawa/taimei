import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { PublicRoute } from "../public/route";
import { withPublicAppAt } from "./opened-public-application";

describe("application public は URL を route に読む", () => {
  it.each([
    ["/", PublicRoute.Landing()],
    ["/privacy", PublicRoute.Privacy()],
    ["/privacy/", PublicRoute.Privacy()],
    [
      "/no-such-page",
      PublicRoute.NotFound({ params: { "*": "no-such-page" } }),
    ],
  ])("%s を開くと、その path の route になる", async (url, route) => {
    expect(await withPublicAppAt(url, (app) => Effect.sync(app.route))).toEqual(
      route,
    );
  });

  it("URL が変わると、新しい URL の route に替わる", async () => {
    expect(
      await withPublicAppAt("/no-such-page", (app) =>
        app.navigate("/privacy").pipe(Effect.map(app.route)),
      ),
    ).toEqual(PublicRoute.Privacy());
  });
});
