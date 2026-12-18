import { Match, Schema } from "effect";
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

export const TeamListSnapshot = Schema.Struct({
  version: Schema.Finite,
  teams: Schema.Array(
    Schema.Struct({
      id: TeamId,
      name: Schema.String,
      assignedUserIds: Schema.Array(Schema.String),
    }),
  ),
});
export type TeamListSnapshot = typeof TeamListSnapshot.Type;

export const LIFETIME_MS = 3_600_000;

const decodeSnapshot = Schema.decodeUnknownSync(TeamListSnapshot);

type PlacedVersion = Readonly<{ version: number; workerVersion: string }>;

type PlacedTeamList =
  | { readonly _tag: "Empty" }
  | (PlacedVersion & { readonly _tag: "Fresh" })
  | (PlacedVersion & { readonly _tag: "Expired" });

export class TeamListStore {
  constructor(private readonly sql: SqlStorage) {
    sql.exec(
      "CREATE TABLE IF NOT EXISTS team_list (position INTEGER PRIMARY KEY, team_id TEXT NOT NULL, name TEXT NOT NULL, assigned_user_ids TEXT NOT NULL)",
    );
    sql.exec(
      "CREATE TABLE IF NOT EXISTS team_list_meta (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL, worker_version TEXT NOT NULL, stored_at INTEGER NOT NULL)",
    );
  }

  #placed(): PlacedTeamList {
    const [meta] = this.sql
      .exec("SELECT version, worker_version, stored_at FROM team_list_meta")
      .toArray();
    if (meta === undefined) {
      return { _tag: "Empty" };
    }
    const placed = {
      version: Number(meta.version),
      workerVersion: String(meta.worker_version),
    };
    return Number(meta.stored_at) > Date.now() - LIFETIME_MS
      ? { _tag: "Fresh", ...placed }
      : { _tag: "Expired", ...placed };
  }

  read(workerVersion: string): TeamListSnapshot | undefined {
    const placed = this.#placed();
    if (placed._tag !== "Fresh" || placed.workerVersion !== workerVersion) {
      return undefined;
    }
    try {
      const teams = this.sql
        .exec(
          "SELECT team_id, name, assigned_user_ids FROM team_list ORDER BY position",
        )
        .toArray()
        .map((row) => ({
          id: row.team_id,
          name: row.name,
          assignedUserIds: JSON.parse(String(row.assigned_user_ids)),
        }));
      return decodeSnapshot({ version: placed.version, teams });
    } catch {
      this.clear();
      return undefined;
    }
  }

  replace(workerVersion: string, snapshot: TeamListSnapshot) {
    const isSameList = (placed: PlacedVersion) =>
      placed.version === snapshot.version &&
      placed.workerVersion === workerVersion;
    const rewrite = () => this.#rewrite(workerVersion, snapshot);
    Match.valueTags(this.#placed(), {
      Empty: rewrite,
      Fresh: (placed) => {
        if (snapshot.version >= placed.version && !isSameList(placed)) {
          rewrite();
        }
      },
      Expired: (placed) => {
        if (isSameList(placed)) {
          this.sql.exec("UPDATE team_list_meta SET stored_at = ?", Date.now());
        } else {
          rewrite();
        }
      },
    });
  }

  #rewrite(workerVersion: string, { version, teams }: TeamListSnapshot) {
    this.clear();
    teams.forEach((team, position) =>
      this.sql.exec(
        "INSERT INTO team_list (position, team_id, name, assigned_user_ids) VALUES (?, ?, ?, ?)",
        position,
        team.id,
        team.name,
        JSON.stringify(team.assignedUserIds),
      ),
    );
    this.sql.exec(
      "INSERT INTO team_list_meta (id, version, worker_version, stored_at) VALUES (1, ?, ?, ?)",
      version,
      workerVersion,
      Date.now(),
    );
  }

  clear() {
    this.sql.exec("DELETE FROM team_list");
    this.sql.exec("DELETE FROM team_list_meta");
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
