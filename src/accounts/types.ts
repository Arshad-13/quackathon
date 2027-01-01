/**
 * The contract between the accounts server and its pages. Safe to import in the browser.
 * docs/ACCOUNTS.md has the rules behind it.
 */
import type { Plan, PlanReport, Status } from "../types.ts";

export const MAX_PLANS = 10;
export const MAX_WATCHED = 3;
/** Across everyone, because each daily check uses our shared Produck limits. */
export const MAX_WATCHED_OVERALL = 20;
/** Older checks of a plan are deleted. */
export const MAX_HISTORY = 30;

export type Provider = "github" | "google";

/** GET /api/account. Accounts are off when the site has no database, and the pages then hide them. */
export type Account =
  | { enabled: false }
  | { enabled: true; providers: Provider[]; user: { name: string; image?: string } | null };

export type StatusCounts = Record<Status, number>;

export type PlanSummary = {
  id: string;
  name: string;
  watched: boolean;
  createdAt: string;
  updatedAt: string;
  /** Goes up with every change to the plan itself. */
  revision: number;
  /** The newest check of the plan as it is now. Absent when there is none, it failed, or `missed` is set. */
  latest?: { checkedAt: string; counts: StatusCounts; affected: number };
  /** When a daily check began that never saved an answer, so older results can't be called current. */
  missed?: string;
};

/** One saved check. A failed run has no report, and must never look like a good result. */
export type HistoryEntry = {
  id: string;
  checkedAt: string;
  trigger: "daily" | "manual";
  report?: PlanReport;
  /** Set when the whole check failed, in words for the user. */
  error?: string;
};

export type SavedPlan = PlanSummary & { plan: Plan };

/** GET /api/plans */
export type PlanList = { plans: PlanSummary[] };
/** POST /api/plans. Answers 201 with a PlanSummary. */
export type NewPlan = { plan: Plan };
/**
 * PATCH /api/plans/[id]: a plan, `watched`, or both. Answers with a PlanSummary.
 * A plan needs the revision it was opened from. If the saved plan has moved on, the answer is 409 and nothing changes.
 */
export type PlanChange = { plan: Plan; revision: number; watched?: boolean } | { watched: boolean };
/** GET /api/plans/[id]. Newest check first. */
export type PlanDetail = { plan: SavedPlan; history: HistoryEntry[] };
export type DiscordSettings = {
  available: boolean;
  configured: boolean;
  enabled: boolean;
  ready: boolean;
  /** Where the saved webhook posts. Null when nothing usable is saved. */
  service: "discord" | "slack" | null;
};
// DELETE /api/plans/[id] answers 204.
// POST /api/plans/[id]/check answers with the new HistoryEntry.
// Every refusal is { error: string } with a message for the user: 400, 401, 403, 404, 409, 413, 429 or 503.
