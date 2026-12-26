import { DatabaseSync } from "node:sqlite";
import type { SqlStorage } from "../team-list-store";

export const sqliteStorage = (): SqlStorage => {
  const db = new DatabaseSync(":memory:");
  return {
    exec: (query, ...bindings) => {
      const rows = db.prepare(query).all(...bindings);
      return { toArray: () => rows };
    },
  };
};
