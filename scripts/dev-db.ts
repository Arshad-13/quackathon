import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

// A throwaway database for local trials. Set DEV_DB_DIR to keep its data between runs.
const db = new PGlite(process.env.DEV_DB_DIR);
const server = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 5433, maxConnections: 20 });
await server.start();
console.log("Local database: DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5433/postgres?sslmode=disable");

process.once("SIGINT", async () => {
  await server.stop();
  await db.close();
  process.exit(0);
});
