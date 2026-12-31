import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { accountsConfig } from "../../src/accounts/config.ts";
import { createPool } from "../../src/accounts/db.ts";
import * as store from "../../src/accounts/store.ts";
import { plan, secret } from "./helpers.ts";

test("accounts need a database, a secret and one whole provider", () => {
  const full = { DATABASE_URL: "postgres://x", BETTER_AUTH_SECRET: secret, GITHUB_CLIENT_ID: "i", GITHUB_CLIENT_SECRET: "s" };
  assert.deepEqual(Object.keys(accountsConfig(full)!.providers), ["github"]);
  for (const key of Object.keys(full)) assert.equal(accountsConfig({ ...full, [key]: "" }), undefined, key);
  for (const weak of ["x".repeat(31), ` ${"x".repeat(31)} `, " ".repeat(40)])
    assert.equal(accountsConfig({ ...full, BETTER_AUTH_SECRET: weak }), undefined);
  assert.ok(accountsConfig({ ...full, BETTER_AUTH_SECRET: "x".repeat(32) }));
  assert.equal(accountsConfig({ ...full, GITHUB_CLIENT_SECRET: "", GOOGLE_CLIENT_ID: "i" }), undefined);
  const both = accountsConfig({ ...full, GOOGLE_CLIENT_ID: "i", GOOGLE_CLIENT_SECRET: "s" });
  assert.deepEqual(Object.keys(both!.providers), ["github", "google"]);

  const onVercel = { ...full, VERCEL: "1", VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "site.example" };
  assert.equal(accountsConfig(onVercel)!.baseURL, "https://site.example");
  assert.equal(accountsConfig({ ...full, NODE_ENV: "development" })!.baseURL, "http://localhost:3000");
});

const script = fileURLToPath(new URL("../../scripts/migrate.ts", import.meta.url));
const run = (extra: Record<string, string>) =>
  promisify(execFile)(process.execPath, [script], {
    env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, ...extra } as unknown as NodeJS.ProcessEnv,
  });

test("the migration script does nothing without a database and hides errors", async () => {
  assert.match((await run({})).stdout, /No DATABASE_URL/);
  await assert.rejects(run({ DATABASE_URL: "postgres://user:hunter2@127.0.0.1:1/x" }), (error: any) => {
    assert.equal(error.code, 1);
    assert.doesNotMatch(error.stdout + error.stderr, /hunter2|127\.0\.0\.1/);
    return true;
  });
});

test("a Vercel build changes the tables only in production", async () => {
  const broken = { DATABASE_URL: "postgres://user:x@127.0.0.1:1/x", VERCEL: "1" };
  for (const VERCEL_ENV of ["preview", "development"])
    assert.match((await run({ ...broken, VERCEL_ENV })).stdout, /Skipped/);
  // Production does try, and fails because nothing listens there.
  await assert.rejects(run({ ...broken, VERCEL_ENV: "production" }));
});

test("migrates twice over a real connection, and the store works through a pool", async (t) => {
  const db = new PGlite();
  const server = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 0, maxConnections: 10 });
  await server.start();
  const url = `postgres://postgres:postgres@${server.getServerConn()}/postgres?sslmode=disable`;
  const pool = createPool(url);
  t.after(async () => {
    await pool.end();
    await server.stop();
    await db.close();
  });

  for (let i = 0; i < 2; i++) assert.match((await run({ DATABASE_URL: url })).stdout, /up to date/);
  // An earlier version of the function took no revision, and a rerun must not leave both.
  await pool.query(`create function change_plan(text, uuid, json, boolean, int, int) returns text
    language sql as 'select ''old''::text'`);
  await run({ DATABASE_URL: url });
  const functions = await pool.query("select count(*)::int as found from pg_proc where proname = 'change_plan'");
  assert.equal(functions.rows[0].found, 1);
  await pool.query(`insert into "user" (id, name, email, "emailVerified") values ('u', 'n', 'e@example.test', false)`);
  const id = await store.createPlan(pool, "u", plan);
  assert.equal(await store.changePlan(pool, "u", id!, { watched: true }), "ok");
  const claim = await store.claimDuePlan(pool);
  await store.recordCheck(pool, claim!, "daily", { error: "no" });
  assert.equal((await store.planDetail(pool, "u", id!))!.history.length, 1);
  assert.equal(await store.countDue(pool), 0);
});
