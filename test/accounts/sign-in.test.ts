import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createAuth, type Auth } from "../../src/accounts/auth.ts";
import { origin, secret, testDatabase } from "./helpers.ts";

let test_: Awaited<ReturnType<typeof testDatabase>>;
let auth: Auth;
const realFetch = globalThis.fetch;
const profile = { email: "person@example.test" };
const idToken = [{ alg: "RS256" }, { sub: "g-1", email: "other@example.test", email_verified: true, name: "G" }]
  .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".") + ".signature";

before(async () => {
  test_ = await testDatabase();
  const credentials = { clientId: "test-id", clientSecret: "test-secret" };
  auth = createAuth({
    database: test_.database, secret, baseURL: origin, onVercel: true,
    providers: { github: credentials, google: credentials },
  });
  // Stands in for both providers. Nothing leaves this process.
  globalThis.fetch = async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    const reply =
      url.startsWith("https://github.com/login/oauth/access_token") ? { access_token: "plain-github-token", token_type: "bearer" }
      : url === "https://api.github.com/user" ? { id: 7, login: "person", name: "Person", email: profile.email }
      : url === "https://api.github.com/user/emails" ? [{ email: profile.email, primary: true, verified: true }]
      : url.startsWith("https://oauth2.googleapis.com/token") ? { access_token: "plain-google-token", id_token: idToken, token_type: "bearer" }
      : undefined;
    return reply ? Response.json(reply) : new Response("unexpected", { status: 500 });
  };
});
after(async () => {
  globalThis.fetch = realFetch;
  await test_.pglite.close();
});

const cookies = (response: Response) => response.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");
const headers = { origin, "x-vercel-forwarded-for": "203.0.113.9", "user-agent": "TestBrowser" };

async function signIn(provider: "github" | "google") {
  const start = await auth.handler(new Request(`${origin}/api/auth/sign-in/social`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ provider, callbackURL: "/plans" }),
  }));
  const state = new URL((await start.json()).url).searchParams.get("state");
  return auth.handler(new Request(`${origin}/api/auth/callback/${provider}?code=abc&state=${state}`, {
    headers: { ...headers, cookie: cookies(start) },
  }));
}

test("signs in through a provider, storing no address and no readable token", async () => {
  const response = await signIn("github");
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "/plans");
  const session = await auth.api.getSession({ headers: new Headers({ cookie: cookies(response) }) });
  assert.equal(session?.user.name, "Person");

  const sessions = (await test_.db.query('select * from "session"')).rows;
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].ipAddress, "");
  assert.equal(sessions[0].userAgent, "");
  const [account] = (await test_.db.query('select * from "account"')).rows;
  assert.ok(account.accessToken && !account.accessToken.includes("plain-github-token"));
  assert.equal(account.password, null);
});

test("does not store the ID token", async () => {
  assert.equal((await signIn("google")).status, 302);
  assert.equal((await signIn("google")).status, 302, "also when signing in again");
  const [account] = (await test_.db.query(`select * from "account" where "providerId" = 'google'`)).rows;
  assert.equal(account.idToken, null);
  assert.ok(!account.accessToken.includes("plain-google-token"));
});

test("does not join a second provider to an account by its email", async () => {
  await test_.db.query(`update "user" set "emailVerified" = true`);
  await test_.db.query(`update "user" set email = 'other@example.test' where email = $1`, [profile.email])
    .catch(() => {});
  await test_.db.query(`delete from "user" where email = 'other@example.test' and id in
    (select "userId" from "account" where "providerId" = 'google')`);
  await test_.db.query(`update "user" set email = 'other@example.test'`);
  const response = await signIn("google");
  assert.match(response.headers.get("location") ?? "", /error/);
  assert.equal((await test_.db.query(`select * from "account" where "providerId" = 'google'`)).rows.length, 0);
});

test("a sign-in that can't be tied to a request lands on /plans", async () => {
  const response = await auth.handler(new Request(`${origin}/api/auth/callback/github?code=abc&state=forged`, { headers }));
  assert.equal(response.status, 302);
  assert.match(response.headers.get("location") ?? "", /^\/plans\?(.*&)?error=/);
});

test("keeps no address in any table", async () => {
  const { rows } = await test_.db.query("select tablename from pg_tables where schemaname = 'public'");
  const tables = rows.map(({ tablename }) => tablename).sort();
  assert.deepEqual(tables, ["account", "plan_check", "saved_plan", "session", "user", "verification"]);
  for (const table of tables) {
    const found = JSON.stringify((await test_.db.query(`select * from "${table}"`)).rows);
    assert.doesNotMatch(found, /203\.0\.113|TestBrowser/, table);
  }
});

test("has no password sign-in and never hands out provider tokens", async () => {
  for (const path of ["sign-up/email", "sign-in/email", "get-access-token", "refresh-token"]) {
    const response = await auth.handler(new Request(`${origin}/api/auth/${path}`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ email: "x@example.test", password: "password-12345", name: "x", providerId: "github" }),
    }));
    assert.ok(response.status >= 400, path);
  }
});

test("limits repeated sign-in attempts from one address", async () => {
  const limited = createAuth(
    { database: test_.database, secret, baseURL: origin, onVercel: true, providers: { github: { clientId: "i", clientSecret: "s" } } },
    { rateLimit: { enabled: true } },
  );
  const attempt = (address: string) => limited.handler(new Request(`${origin}/api/auth/sign-in/social`, {
    method: "POST",
    headers: { origin, "content-type": "application/json", "x-vercel-forwarded-for": address },
    body: JSON.stringify({ provider: "github" }),
  }));
  for (let i = 0; i < 3; i++) assert.equal((await attempt("203.0.113.20")).status, 200);
  assert.equal((await attempt("203.0.113.20")).status, 429);
  assert.equal((await attempt("203.0.113.21")).status, 200);
});
