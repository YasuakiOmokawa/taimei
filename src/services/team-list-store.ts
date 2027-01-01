import { Schema } from "effect";
import { TeamId } from "@/db/ids";

export type SqlStorage = {
  exec(
    query: string,
    ...bindings: (string | number)[]
  ): { toArray(): Record<string, unknown>[] };
};

export type DurableObjectContext = {
  readonly storage: { readonly sql: SqlStorage };
};

const Teams = Schema.Array(
  Schema.Struct({
    id: TeamId,
    name: Schema.String,
    assignedUserIds: Schema.Array(Schema.String),
  }),
);

export const TeamListSnapshot = Schema.Struct({
  version: Schema.Finite,
  teams: Teams,
});
export type TeamListSnapshot = typeof TeamListSnapshot.Type;

const LIFETIME_MS = 3_600_000;

const TeamsAsText = Schema.fromJsonString(Teams);
const decodeTeams = Schema.decodeUnknownSync(TeamsAsText);
const encodeTeams = Schema.encodeSync(TeamsAsText);

const TABLES_BEFORE_SNAPSHOT = ["team_list", "team_list_meta"];

export class TeamListStore {
  constructor(private readonly sql: SqlStorage) {
    for (const table of TABLES_BEFORE_SNAPSHOT) {
      sql.exec(`DROP TABLE IF EXISTS ${table}`);
    }
    sql.exec(
      "CREATE TABLE IF NOT EXISTS team_list_snapshot (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL, worker_version TEXT NOT NULL, stored_at INTEGER NOT NULL, teams TEXT NOT NULL)",
    );
  }

  #placed() {
    const [placed] = this.sql
      .exec(
        "SELECT version, worker_version, stored_at, teams FROM team_list_snapshot",
      )
      .toArray();
    return (
      placed && {
        version: Number(placed.version),
        workerVersion: String(placed.worker_version),
        isFresh: Number(placed.stored_at) > Date.now() - LIFETIME_MS,
        teams: placed.teams,
      }
    );
  }

  read(workerVersion: string): TeamListSnapshot | undefined {
    const placed = this.#placed();
    if (!placed?.isFresh || placed.workerVersion !== workerVersion) {
      return undefined;
    }
    try {
      return { version: placed.version, teams: decodeTeams(placed.teams) };
    } catch {
      this.clear();
      return undefined;
    }
  }

  replace(workerVersion: string, snapshot: TeamListSnapshot) {
    const placed = this.#placed();
    if (
      placed?.isFresh &&
      (snapshot.version < placed.version ||
        (snapshot.version === placed.version &&
          workerVersion === placed.workerVersion))
    ) {
      return;
    }
    this.sql.exec(
      "INSERT OR REPLACE INTO team_list_snapshot (id, version, worker_version, stored_at, teams) VALUES (1, ?, ?, ?, ?)",
      snapshot.version,
      workerVersion,
      Date.now(),
      encodeTeams(snapshot.teams),
    );
  }

  clear() {
    this.sql.exec("DELETE FROM team_list_snapshot");
  }
}

export type TeamListStub = {
  read(
    workerVersion: string,
  ): TeamListSnapshot | undefined | Promise<TeamListSnapshot | undefined>;
  replace(
    workerVersion: string,
    snapshot: TeamListSnapshot,
  ): void | Promise<void>;
  clear(): void | Promise<void>;
};
