import type { DurableObjectContext } from "@/src/services/team-list-store";

export class DurableObject {
  constructor(
    protected readonly ctx: DurableObjectContext,
    protected readonly env: unknown,
  ) {}
}
