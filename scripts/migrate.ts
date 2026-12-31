import pg from "pg";
import { migrate } from "../src/accounts/migrate.ts";
import { trustWindowsCertificates } from "../src/certificates.ts";

const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;

if (process.env.VERCEL === "1" && process.env.VERCEL_ENV !== "production") {
  // A preview can be any branch, and it may use the same database as the real site.
  console.log("Skipped the database migration: only a production build changes the tables");
} else if (!connectionString) {
  console.log("No DATABASE_URL, so there are no tables to create");
} else {
  let client: pg.Client | undefined;
  try {
    trustWindowsCertificates();
    client = new pg.Client({ connectionString, connectionTimeoutMillis: 15_000 });
    client.on("error", () => {});
    await client.connect();
    await migrate(client);
    console.log("The database is up to date");
  } catch {
    // The error can hold the connection string.
    console.error("The database migration failed");
    process.exitCode = 1;
  } finally {
    await client?.end().catch(() => {});
  }
}
