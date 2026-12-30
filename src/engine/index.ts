import { trustWindowsCertificates } from "../certificates.ts";
import { checkers } from "../checkers/index.ts";
import { loadKey } from "../key.ts";
import { findAffected } from "../plan/ripple.ts";
import { Router } from "../router.ts";
import type { Plan, PlanReport } from "../types.ts";
import { runChecks, type RunOptions } from "./run.ts";

let router: Router | undefined;

/**
 * One router for all requests, so that found routes are remembered. Made on first use, because
 * `next build` and the tests import this file without a key.
 */
function sharedRouter(): Router {
  if (!router) {
    trustWindowsCertificates();
    // A slow service must leave time for a retry or a backup within each check's 25 seconds.
    router = new Router({ apiKey: loadKey(), timeoutMs: 8_000 });
  }
  return router;
}

/**
 * Checks a plan against live data. Rejects when we have no key: the web API turns that into a safe
 * message. Server only, because it uses our Produck key.
 */
export async function runPlan(plan: Plan, router: RunOptions["router"] = sharedRouter()): Promise<PlanReport> {
  const results = await runChecks(plan, { checkers, router });
  return { plan, results, affected: findAffected(plan, results), checkedAt: new Date().toISOString() };
}
