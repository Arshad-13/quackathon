import { createHash, timingSafeEqual } from "node:crypto";
import { validatePlan } from "../plan/validate.ts";
import type { Plan, PlanReport } from "../types.ts";
import { answer, OFF, refuse, safely } from "./http.ts";
import { discordSummary, type discordNotifications } from "./discord.ts";
import type { discordCredentials } from "./discord-credentials.ts";
import { webhookSender } from "./slack.ts";
import type { Services } from "./services.ts";
import * as store from "./store.ts";

const WORKERS = 2;
const START_BUDGET_MS = 200_000;
// The last plan starts before the budget ends, and must still finish within the route's 300 seconds.
const PLAN_TIMEOUT_MS = 80_000;
const DID_NOT_FINISH = "The daily check could not be completed";

type Options = {
  secret: () => string | undefined;
  services: () => Services | undefined;
  /** Checks one plan and returns a report that is safe to store. */
  run: (plan: Plan) => Promise<PlanReport>;
  discord?: ReturnType<typeof discordNotifications>;
  personalDiscord?: { credentials: ReturnType<typeof discordCredentials>; baseURL?: string; send?: typeof fetch };
  now?: () => number;
  budgetMs?: number;
  timeoutMs?: number;
};

export function createCronHandler(options: Options) {
  const { secret, services, run, discord, personalDiscord } = options;
  const now = options.now ?? (() => performance.now());
  const budgetMs = options.budgetMs ?? START_BUDGET_MS;
  const timeoutMs = options.timeoutMs ?? PLAN_TIMEOUT_MS;

  async function runInTime(plan: Plan): Promise<PlanReport> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
    });
    try {
      const checked = validatePlan(plan);
      if (!checked.ok) throw new Error("invalid");
      return await Promise.race([run(checked.plan), deadline]);
    } finally {
      clearTimeout(timer);
    }
  }

  return (request: Request) =>
    safely(async () => {
      if (!authorized(request.headers.get("authorization"), secret())) return refuse(401, "Not allowed");
      const found = services();
      if (!found) return refuse(503, OFF);
      const { db } = found;
      const started = now();
      let checked = 0;
      let failed = 0;

      async function worker() {
        while (now() - started < budgetMs) {
          const claim = await store.claimDuePlan(db);
          if (!claim) return;
          try {
            let outcome: store.Outcome;
            try {
              outcome = { report: await runInTime(claim.plan) };
            } catch {
              outcome = { error: DID_NOT_FINISH };
            }
            // Once more after a database error, or the plan would wait a day for an answer.
            const save = () => store.recordCheck(db, claim, "daily", outcome);
            const saved = await save().catch(save);
            if ("report" in outcome) checked += 1;
            else failed += 1;
            const fallback = discord?.allows(claim.id) ? discord : undefined;
            if (saved?.report && (fallback || personalDiscord?.credentials)) {
              try {
                const settings = await store.readDiscord(db, claim.userId, claim.id);
                if (!settings) continue;
                const deliver = settings.enabled === true
                  ? webhookSender(personalDiscord?.credentials?.open(settings.webhook, claim.userId, claim.id),
                    personalDiscord?.send)
                  : settings.enabled === null && settings.webhook === null ? fallback?.deliver : undefined;
                if (!deliver) continue;
                const before = await store.previousCheckReport(db, claim);
                const summary = discordSummary(saved.report, before,
                  { planId: claim.id, baseURL: personalDiscord?.baseURL ?? fallback?.baseURL });
                if (summary && await store.claimDiscordDelivery(db, claim, settings) && !await deliver(summary))
                  console.warn("FactLock Discord delivery failed");
              } catch {
                console.warn("FactLock Discord delivery failed");
              }
            }
          } catch {
            failed += 1;
          }
        }
      }

      const workers = await Promise.allSettled(Array.from({ length: WORKERS }, worker));
      // Tidying up can wait for tomorrow, so it never fails the job.
      await store.removeExpired(db).catch(() => {});
      if (workers.some(({ status }) => status === "rejected")) throw new Error("claim failed");
      return answer({ checked, failed, left: await store.countDue(db) });
    });
}

/** Compares hashes, so that the time taken says nothing about the secret. */
function authorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  const hash = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(hash(header), hash(`Bearer ${secret}`));
}
