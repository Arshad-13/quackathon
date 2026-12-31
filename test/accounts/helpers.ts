import { PGlite } from "@electric-sql/pglite";
import { createAuth, type Auth } from "../../src/accounts/auth.ts";
import { singleConnectionPool, type Db } from "../../src/accounts/db.ts";
import { migrate } from "../../src/accounts/migrate.ts";
import type { Services } from "../../src/accounts/services.ts";
import { samplePlan } from "../../src/samples/plan.ts";
import type { Plan, PlanReport } from "../../src/types.ts";

export const origin = "https://app.example";
export const env = { NODE_ENV: "production", FACTLOCK_ORIGINS: origin, VERCEL: "1" };
export const secret = "test-only-9fK2mQx7Lp0vZr4Ws8Yc1Nb6Hd3Jg5Ta";
export const plan: Plan = { version: 1, name: "Plan", assumptions: [samplePlan.assumptions[0]], parts: [] };

export function report(input: Plan): PlanReport {
  return {
    plan: input,
    checkedAt: new Date().toISOString(),
    affected: [],
    results: input.assumptions.map(({ id }) => ({
      assumptionId: id, status: "holds", actual: 80, checkedAt: new Date().toISOString(), trace: [],
    })),
  };
}

/** PGlite's query() takes one statement only; pg also takes a whole script when there are no values. */
export function likePg(db: PGlite): Db {
  return {
    async query(text, params) {
      if (params?.length) return db.query(text, params);
      return (await db.exec(text)).at(-1) ?? { rows: [] };
    },
  };
}

export async function testDatabase() {
  const pglite = new PGlite();
  const db = likePg(pglite);
  await migrate(db);
  const database = singleConnectionPool(db) as never;
  const input = { database, secret, baseURL: origin, providers: {}, onVercel: true };
  // Passwords exist only here, to make sessions without a provider.
  const auth = createAuth(input, { emailAndPassword: { enabled: true }, rateLimit: { enabled: false } });
  const services: Services = { db, auth: auth as Auth, providers: ["github"] };
  return { pglite, db, database, auth, services };
}

/** Signs up a user and returns the cookie of their session. */
export async function signUp(auth: Auth, name: string) {
  const { headers, response } = await auth.api.signUpEmail({
    body: { name, email: `${name}-${crypto.randomUUID()}@example.test`, password: "test-password-only" },
    returnHeaders: true,
  });
  return { id: response.user.id, cookie: headers.getSetCookie().map((line) => line.split(";")[0]).join("; ") };
}

export function request(method: string, path: string, cookie?: string, body?: unknown, headers: HeadersInit = {}) {
  const all = new Headers({ origin, "content-type": "application/json" });
  if (cookie) all.set("cookie", cookie);
  new Headers(headers).forEach((value, key) => all.set(key, value));
  return new Request(`${origin}${path}`, {
    method,
    headers: all,
    ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}
