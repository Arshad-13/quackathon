import { readFile } from "node:fs/promises";
import { getMigrations } from "better-auth/db/migration";
import { authOptions } from "./auth.ts";
import { singleConnectionPool, type Db } from "./db.ts";

/**
 * Creates the tables, and is safe to run again. Needs one connection (not a pool), because everything
 * runs in one transaction. Its lock makes a second build wait, also behind a transaction pooler.
 */
export async function migrate(client: Db): Promise<void> {
  const schema = await readFile(new URL("../../db/schema.sql", import.meta.url), "utf8");
  await client.query("begin");
  try {
    await client.query("select pg_advisory_xact_lock(hashtext('factlock.migrate'))");
    const database = singleConnectionPool(client) as never;
    // Only the table layout matters here, so no real secret or provider is needed.
    const options = authOptions({ database, secret: "", baseURL: "http://localhost", providers: {}, onVercel: false });
    const { runMigrations } = await getMigrations(options);
    await runMigrations();
    await client.query(schema);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  }
}
