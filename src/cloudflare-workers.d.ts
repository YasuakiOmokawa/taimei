declare module "cloudflare:workers" {
  type DurableObjectContext =
    import("@/src/services/team-list-store").DurableObjectContext;

  export abstract class DurableObject {
    protected readonly ctx: DurableObjectContext;
    protected readonly env: unknown;
    constructor(ctx: DurableObjectContext, env: unknown);
  }
}
