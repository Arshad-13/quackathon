import pg from "pg";
import { trustWindowsCertificates } from "../certificates.ts";

/** What the store needs. A pg Pool and PGlite both fit. */
export type Db = { query(text: string, params?: unknown[]): Promise<{ rows: any[] }> };

export function createPool(connectionString: string): pg.Pool {
  trustWindowsCertificates();
  const pool = new pg.Pool({
    connectionString,
    max: 3,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
    query_timeout: 10_000,
  });
  // Without a listener, a dropped idle connection would end the process. The error can name the server.
  pool.on("error", () => console.error("A database connection was lost"));
  return pool;
}

/**
 * One connection dressed as a pool, so that Better Auth's migration runs inside our transaction.
 * Queries take turns, because one connection can only answer one at a time.
 */
export function singleConnectionPool(client: Db) {
  let last: Promise<unknown> = Promise.resolve();
  const query = (text: string, params?: unknown[]) => {
    const next = last.then(() => client.query(text, params));
    last = next.catch(() => {});
    return next;
  };
  return { connect: async () => ({ query, release() {} }), end: async () => {} };
}
