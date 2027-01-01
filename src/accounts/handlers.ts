import { validatePlan } from "../plan/validate.ts";
import { rateLimit } from "../server/check-limits.ts";
import { acceptsJson, readJson, requestPolicy, RequestProblem } from "../server/check-request.ts";
import type { Plan } from "../types.ts";
import { answer, FAILED, OFF, privateHeaders, refuse, safely } from "./http.ts";
import { discordConnectionTest } from "./discord.ts";
import { describeDiscord, discordCredentials } from "./discord-credentials.ts";
import { slackUrl, webhookSender, webhookUrl as parseWebhook } from "./slack.ts";
import type { Services } from "./services.ts";
import * as store from "./store.ts";
import { MAX_PLANS, MAX_WATCHED, type Account, type PlanChange, type PlanList } from "./types.ts";

export type Dependencies = {
  services: () => Services | undefined;
  /** The same handler as /api/check, so that limits and cache are shared. */
  check: (request: Request, options: { fresh: boolean }) => Promise<Response>;
  env?: Parameters<typeof requestPolicy>[0];
  discordFetch?: typeof fetch;
};

type Signed = Services & { userId: string };

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND = "This plan was not found";
const UNSAVABLE = "The plan has a character that can't be saved";
const CHANGED_ELSEWHERE = "This plan was changed somewhere else. Open it again before saving";
// The largest number the database column holds.
const MAX_REVISION = 2 ** 31 - 1;

export function createAccountHandlers({ services, check, env = process.env, discordFetch = fetch }: Dependencies) {
  const policy = requestPolicy(env);
  const credentials = discordCredentials(env.FACTLOCK_DISCORD_ENCRYPTION_KEY);
  const admitDiscordTest = rateLimit(30, 3, () => performance.now());

  /** Runs `work` only for a signed-in user, and for changes only when they come from our own site. */
  function signedIn(request: Request, work: (signed: Signed) => Promise<Response>) {
    return safely(async () => {
      const found = services();
      if (!found) return refuse(503, OFF);
      if (request.method !== "GET" && !policy.allows(request))
        return refuse(403, "Make changes from the FactLock website");
      const session = await found.auth.api.getSession({ headers: request.headers, query: { disableRefresh: true } });
      if (!session) return refuse(401, "Sign in first");
      try {
        return await work({ ...found, userId: session.user.id });
      } catch (error) {
        if (error instanceof RequestProblem) return refuse(error.status, error.message);
        throw error;
      }
    });
  }

  function onePlan(request: Request, id: string, work: (signed: Signed) => Promise<Response>) {
    return signedIn(request, async (signed) => (ID.test(id) ? work(signed) : refuse(404, NOT_FOUND)));
  }

  return {
    account: (request: Request) =>
      safely(async () => {
        const found = services();
        if (!found) return answer({ enabled: false } satisfies Account);
        const { response, headers } = await found.auth.api.getSession({ headers: request.headers, returnHeaders: true });
        const user = response && {
          name: response.user.name,
          ...(response.user.image && { image: response.user.image }),
        };
        const result = answer({ enabled: true, providers: found.providers, user: user ?? null } satisfies Account);
        // Reading a session can renew its cookie.
        for (const cookie of headers.getSetCookie()) result.headers.append("Set-Cookie", cookie);
        return result;
      }),

    list: (request: Request) =>
      signedIn(request, async ({ db, userId }) => answer({ plans: await store.listPlans(db, userId) } satisfies PlanList)),

    create: (request: Request) =>
      signedIn(request, async ({ db, userId }) => {
        const body = await readBody(request);
        const plan = readPlan(body.plan);
        const id = await store.createPlan(db, userId, plan);
        if (!id) return refuse(409, `You can save up to ${MAX_PLANS} plans. Delete one first`);
        return answer(await store.findPlan(db, userId, id), 201);
      }),

    detail: (request: Request, id: string) =>
      onePlan(request, id, async ({ db, userId }) => {
        const detail = await store.planDetail(db, userId, id);
        return detail ? answer(detail) : refuse(404, NOT_FOUND);
      }),

    change: (request: Request, id: string) =>
      onePlan(request, id, async ({ db, userId }) => {
        const body = await readBody(request);
        const change = readChange(body);
        const result = await store.changePlan(db, userId, id, change);
        if (result === "missing") return refuse(404, NOT_FOUND);
        if (result === "stale") return refuse(409, CHANGED_ELSEWHERE);
        if (result === "too_many_watched") return refuse(409, `You can watch up to ${MAX_WATCHED} plans`);
        if (result === "watching_full") return refuse(409, "Daily checks are full for now. Try again later");
        const saved = await store.findPlan(db, userId, id);
        return saved ? answer(saved) : refuse(404, NOT_FOUND);
      }),

    remove: (request: Request, id: string) =>
      onePlan(request, id, async ({ db, userId }) => {
        if (!(await store.removePlan(db, userId, id))) return refuse(404, NOT_FOUND);
        return new Response(null, { status: 204, headers: privateHeaders });
      }),

    discord: (request: Request, id: string) =>
      onePlan(request, id, async ({ db, userId }) => {
        const stored = await store.readDiscord(db, userId, id);
        if (!stored) return refuse(404, NOT_FOUND);
        const describe = (settings: store.StoredDiscord) => answer(describeDiscord(settings, credentials, userId, id));
        if (request.method === "GET") return describe(stored);
        if (request.method === "DELETE") {
          const removed = await store.writeDiscord(db, userId, id, false, null);
          return removed ? describe(removed) : refuse(404, NOT_FOUND);
        }
        if (!credentials) return refuse(503, "Personal alerts are unavailable on this site");
        if (request.method === "POST") {
          const url = credentials.open(stored.webhook, userId, id);
          const deliver = webhookSender(url, discordFetch);
          if (!deliver) return refuse(409, "Save a working webhook before sending a test");
          const retry = admitDiscordTest(userId);
          if (retry) return refuse(429, "Too many test messages. Try again shortly.", { "Retry-After": String(retry) });
          const service = slackUrl(url) ? "Slack" : "Discord";
          return await deliver(discordConnectionTest(service)) ? answer({ sent: true })
            : refuse(502, `${service} did not confirm delivery. Check the webhook in your channel.`);
        }
        const { enabled, webhookUrl } = await readBody(request);
        if (typeof enabled !== "boolean") return refuse(400, "Choose whether alerts are enabled");
        const destination = typeof webhookUrl === "string" ? parseWebhook(webhookUrl) : undefined;
        if (webhookUrl !== undefined && !destination) return refuse(400, "Enter a Discord or Slack incoming webhook URL");
        if (enabled && !destination && !credentials.open(stored.webhook, userId, id))
          return refuse(409, "Save a working webhook before enabling alerts");
        const encrypted = destination && credentials.seal(destination, userId, id);
        const updated = await store.writeDiscord(db, userId, id, enabled, encrypted);
        return updated ? describe(updated) : refuse(409, "Alert settings changed. Reload the plan and try again.");
      }),

    check: (request: Request, id: string) =>
      onePlan(request, id, async ({ db, userId }) => {
        const start = await store.startCheck(db, userId, id);
        if (!start) return refuse(404, NOT_FOUND);

        // A cached answer is older than it would look in the history, and could outrank a newer daily check.
        const response = await check(checkRequest(request, start.plan), { fresh: true });
        const body = await response.json();
        // Only a finished or a failed run is history. A refusal, such as a rate limit, is passed on.
        if (!response.ok && response.status < 500) {
          const retry = response.headers.get("retry-after");
          return refuse(response.status, body.error, retry ? { "Retry-After": retry } : {});
        }
        const outcome = response.ok ? { report: body } : { error: String(body.error ?? FAILED) };
        const saved = await store.recordCheck(db, start, "manual", outcome);
        return saved ? answer(saved) : refuse(404, NOT_FOUND);
      }),
  };
}

/** The request /api/check would get for this plan from the same visitor. */
function checkRequest(request: Request, plan: Plan): Request {
  const headers = new Headers({ "Content-Type": "application/json" });
  for (const name of ["origin", "sec-fetch-site", "x-vercel-forwarded-for"]) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  return new Request(new URL("/api/check", request.url), { method: "POST", headers, body: JSON.stringify(plan) });
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (!acceptsJson(request.headers)) throw new RequestProblem(415, "Use application/json with UTF-8 encoding");
  const body = await readJson(request);
  if (typeof body !== "object" || body === null || Array.isArray(body))
    throw new RequestProblem(400, "Send the plan as JSON");
  return body as Record<string, unknown>;
}

function readChange({ plan, revision, watched }: Record<string, unknown>): PlanChange {
  if (watched !== undefined && typeof watched !== "boolean")
    throw new RequestProblem(400, '"watched" must be true or false');
  if (plan === undefined) {
    if (watched === undefined) throw new RequestProblem(400, "Nothing to change");
    return { watched };
  }
  const checked = readPlan(plan);
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 1 || revision > MAX_REVISION)
    throw new RequestProblem(400, '"revision" must say which saved version of the plan was changed');
  return { plan: checked, revision, ...(watched !== undefined && { watched }) };
}

function readPlan(value: unknown): Plan {
  const checked = validatePlan(value);
  if (!checked.ok) throw new RequestProblem(400, checked.problems.join(". "));
  if (!store.storable(checked.plan)) throw new RequestProblem(400, UNSAVABLE);
  return checked.plan;
}
