import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createAuthHandler } from "../../src/accounts/auth-handler.ts";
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

/** Our handler in front of the real sign-in library, as the route runs it. */
const served = () => createAuthHandler(() => ({ ...test_.services, auth }));
const post = (path: string, body: BodyInit | undefined, extra: HeadersInit = {}) =>
  served()(new Request(`${origin}${path}`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json", ...extra },
    body,
    ...(body instanceof ReadableStream && { duplex: "half" }),
  }));
const verifications = async () => (await test_.db.query('select value from "verification"')).rows;

test("keeps nothing from a sign-in request beyond what a sign-in needs", async () => {
  await test_.db.query('delete from "verification"');
  const response = await post("/api/auth/sign-in/social", JSON.stringify({
    provider: "github", callbackURL: "/plans", errorCallbackURL: "/plans",
    additionalData: { junk: "KEEPME" }, scopes: ["KEEPME"], loginHint: "KEEPME",
  }));
  assert.equal(response.status, 200);
  assert.doesNotMatch((await response.json()).url, /KEEPME/);
  const stored = JSON.stringify(await verifications());
  assert.doesNotMatch(stored, /KEEPME/);
  assert.match(stored, /plans/);
});

test("refuses large sign-in requests before anything is stored", async () => {
  await test_.db.query('delete from "verification"');
  const big = JSON.stringify({ provider: "github", additionalData: { junk: "x".repeat(20_000) } });
  assert.equal((await post("/api/auth/sign-in/social", big)).status, 413);
  // No length header to trust: the bytes are counted.
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(big));
      controller.close();
    },
  });
  assert.equal((await post("/api/auth/sign-in/social", stream)).status, 413);
  for (const [body, type, status] of [
    [JSON.stringify({ provider: "github", callbackURL: `/${"x".repeat(1001)}` }), "application/json", 400],
    [JSON.stringify({ provider: "github", callbackURL: ["/"] }), "application/json", 400],
    ["{", "application/json", 400],
    ["provider=github", "application/x-www-form-urlencoded", 415],
  ] as const) assert.equal((await post("/api/auth/sign-in/social", body, { "content-type": type })).status, status);
  assert.equal((await post("/api/auth/sign-out", "x".repeat(9000))).status, 413);
  const long = `${origin}/api/auth/callback/github?code=${"x".repeat(5000)}`;
  assert.equal((await served()(new Request(long, { headers }))).status, 414);
  assert.equal((await verifications()).length, 0);
});

test("serves only the addresses the site uses", async () => {
  const signedIn = cookies(await signIn("github"));
  for (const [method, path] of [
    ["GET", "get-session"], ["POST", "update-user"], ["POST", "link-social"], ["POST", "unlink-account"],
    ["GET", "list-sessions"], ["GET", "list-accounts"], ["POST", "revoke-sessions"], ["POST", "get-access-token"],
    ["POST", "sign-in/social/"], ["POST", "/sign-in/social"], ["POST", "Sign-In/Social"], ["POST", "sign-in%2Fsocial"],
    ["GET", "sign-out"], ["POST", "callback/github"], ["GET", "callback/apple"], ["GET", "delete-user/callback"],
  ]) {
    const response = await served()(new Request(`${origin}/api/auth/${path}`, {
      method,
      headers: { ...headers, cookie: signedIn, "content-type": "application/json" },
      ...(method === "POST" && { body: "{}" }),
    }));
    assert.equal(response.status, 404, `${method} ${path}`);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
  // Outside development it only sends people to the site.
  assert.notEqual((await served()(new Request(`${origin}/api/auth/error?error=x`, { headers }))).status, 404);
});

test("signs in and out through the served addresses, also without a body", async () => {
  const start = await post("/api/auth/sign-in/social", JSON.stringify({ provider: "github", callbackURL: "/plans" }));
  const state = new URL((await start.json()).url).searchParams.get("state");
  const done = await served()(new Request(`${origin}/api/auth/callback/github?code=abc&state=${state}`, {
    headers: { ...headers, cookie: cookies(start) },
  }));
  assert.equal(done.headers.get("location"), "/plans");
  for (const body of ["{}", undefined]) {
    const cookie = cookies(await signIn("github"));
    const out = await post("/api/auth/sign-out", body, { cookie });
    assert.equal(out.status, 200);
    assert.equal(await auth.api.getSession({ headers: new Headers({ cookie }) }), null);
  }
});
