import { readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

export type AppRoleUrl = `postgres://taimei_app:${string}`;

export const postgresServerAt = (address: string) => {
  const asOwner = (database: string) =>
    `postgres://postgres:password@${address}/${database}`;

  const onDatabase = async <T>(
    database: string,
    use: (client: Client) => Promise<T>,
  ) => {
    const client = new Client({ connectionString: asOwner(database) });
    await client.connect();
    try {
      return await use(client);
    } finally {
      await client.end();
    }
  };

  const create = (database: string) =>
    onDatabase("postgres", (client) =>
      client.query(`CREATE DATABASE ${database}`),
    );

  return {
    asOwner,
    asApp: (database: string): AppRoleUrl =>
      `postgres://taimei_app:taimei_app@${address}/${database}`,
    create,
    createIfMissing: async (database: string) => {
      const { rowCount } = await onDatabase("postgres", (client) =>
        client.query("SELECT FROM pg_database WHERE datname = $1", [database]),
      );
      if (rowCount === 0) {
        await create(database);
      }
    },
    dropIfExists: (database: string) =>
      onDatabase("postgres", (client) =>
        client.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`),
      ),
    migrateApp: (database: string) =>
      onDatabase(database, async (client) => {
        await migrate(drizzle(client), { migrationsFolder: "drizzle" });
        await client.query(readFileSync("db/local-app-role.sql", "utf8"));
      }),
  };
};

export type PostgresServer = ReturnType<typeof postgresServerAt>;
