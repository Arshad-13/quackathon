import { randomUUID } from "node:crypto";
import { validatePlan } from "../plan/validate.ts";
import type { Plan, PlanReport, Status } from "../types.ts";
import type { Db } from "./db.ts";
import {
  MAX_HISTORY,
  MAX_PLANS,
  MAX_WATCHED,
  MAX_WATCHED_OVERALL,
  type HistoryEntry,
  type PlanChange,
  type PlanDetail,
  type PlanSummary,
  type StatusCounts,
} from "./types.ts";

/** A plan as it was when a check of it began. `checkId` makes saving that check safe to repeat. */
export type CheckStart = {
  checkId: string;
  id: string;
  userId: string;
  plan: Plan;
  revision: number;
  startedAt: string;
};
export type Outcome = { report: PlanReport } | { error: string };
export type ChangeResult = "ok" | "missing" | "stale" | "too_many_watched" | "watching_full";

// `latest` is the newest check of the plan as it is now. An edit raises the revision, which hides older ones.
// `missed` is a daily check, begun after the last edit, that never saved anything. A running one gets 5 minutes.
const SUMMARY = `
  select p.id, p.plan, p.revision, p.watched, p.created_at, p.updated_at, c.checked_at, c.report,
    case when p.claimed_at > p.updated_at and p.claimed_at < now() - interval '5 minutes'
      and (c.checked_at is null or c.checked_at < p.claimed_at) then p.claimed_at end as missed
  from saved_plan p
  left join lateral (
    select checked_at, report from plan_check
    where plan_id = p.id and revision = p.revision
    order by checked_at desc, id desc limit 1
  ) c on true
  where p.user_id = $1`;

export async function listPlans(db: Db, userId: string): Promise<PlanSummary[]> {
  const { rows } = await db.query(`${SUMMARY} order by p.created_at desc, p.id`, [userId]);
  return rows.map(summary);
}

export async function findPlan(db: Db, userId: string, id: string): Promise<PlanSummary | undefined> {
  const { rows } = await db.query(`${SUMMARY} and p.id = $2`, [userId, id]);
  return rows[0] && summary(rows[0]);
}

export async function planDetail(db: Db, userId: string, id: string): Promise<PlanDetail | undefined> {
  const { rows } = await db.query(`${SUMMARY} and p.id = $2`, [userId, id]);
  if (!rows[0]) return undefined;
  const history = await db.query(
    `select c.id, c.checked_at, c.trigger, c.report, c.error
     from plan_check c join saved_plan p on p.id = c.plan_id
     where p.user_id = $1 and p.id = $2
     order by c.checked_at desc, c.id desc limit $3`,
    [userId, id, MAX_HISTORY],
  );
  return { plan: { ...summary(rows[0]), plan: readPlan(rows[0].plan) }, history: history.rows.map(entry) };
}

/** The new plan's id, or undefined when the user has as many as allowed. */
export async function createPlan(db: Db, userId: string, plan: Plan): Promise<string | undefined> {
  const { rows } = await db.query("select add_plan($1, ($2::text)::json, $3) as id", [userId, stored(plan), MAX_PLANS]);
  return rows[0].id ?? undefined;
}

export async function changePlan(db: Db, userId: string, id: string, change: PlanChange): Promise<ChangeResult> {
  const { rows } = await db.query("select change_plan($1, $2, ($3::text)::json, $4, $5, $6, $7) as result", [
    userId,
    id,
    "plan" in change ? stored(change.plan) : null,
    "plan" in change ? change.revision : null,
    change.watched ?? null,
    MAX_WATCHED,
    MAX_WATCHED_OVERALL,
  ]);
  return rows[0].result;
}

export async function removePlan(db: Db, userId: string, id: string): Promise<boolean> {
  const { rows } = await db.query("delete from saved_plan where user_id = $1 and id = $2 returning id", [userId, id]);
  return rows.length > 0;
}

const START = "id, user_id, plan, revision, clock_timestamp()::text as started_at";

export async function startCheck(db: Db, userId: string, id: string): Promise<CheckStart | undefined> {
  const { rows } = await db.query(`select ${START} from saved_plan where user_id = $1 and id = $2`, [userId, id]);
  return rows[0] && checkStart(rows[0]);
}

const TODAY = "(date_trunc('day', now() at time zone 'utc') at time zone 'utc')";
const DUE = `watched and (claimed_at is null or claimed_at < ${TODAY})`;

/** Takes the longest-waiting watched plan for the daily job. A plan is given out once a day. */
export async function claimDuePlan(db: Db): Promise<CheckStart | undefined> {
  const { rows } = await db.query(
    `with next as (
       select id from saved_plan where ${DUE}
       order by claimed_at asc nulls first, created_at, id
       limit 1 for update skip locked
     )
     update saved_plan set claimed_at = now() from next where saved_plan.id = next.id
     returning saved_plan.id, user_id, plan, revision, clock_timestamp()::text as started_at`,
  );
  return rows[0] && checkStart(rows[0]);
}

export async function countDue(db: Db): Promise<number> {
  const { rows } = await db.query(`select count(*)::int as due from saved_plan where ${DUE}`);
  return rows[0].due;
}

export type StoredDiscord = { enabled: boolean | null; webhook: string | null };

export async function readDiscord(db: Db, userId: string, id: string): Promise<StoredDiscord | undefined> {
  const { rows } = await db.query(
    "select discord_enabled as enabled, discord_webhook as webhook from saved_plan where id = $1 and user_id = $2",
    [id, userId],
  );
  return rows[0];
}

/** Undefined webhook preserves the saved destination. Null removes it and keeps delivery off. */
export async function writeDiscord(
  db: Db, userId: string, id: string, enabled: boolean, webhook?: string | null,
): Promise<StoredDiscord | undefined> {
  const { rows } = await db.query(
    `update saved_plan set discord_enabled = $3,
       discord_webhook = case when $4::boolean then $5::text else discord_webhook end
     where id = $1 and user_id = $2 and (not $3 or coalesce($5::text, discord_webhook) is not null)
     returning discord_enabled as enabled, discord_webhook as webhook`,
    [id, userId, enabled, webhook !== undefined, webhook ?? null],
  );
  return rows[0];
}

/** Latest successful report before this check in the same ordering as saved history. */
export async function previousCheckReport(db: Db, start: CheckStart): Promise<PlanReport | undefined> {
  const { rows } = await db.query(
    `select prior.report from plan_check prior
     join plan_check latest on latest.id = $1 and latest.plan_id = prior.plan_id
     join saved_plan p on p.id = latest.plan_id
     where p.id = $2 and p.user_id = $3 and prior.report is not null
       and (prior.checked_at, prior.id) < (latest.checked_at, latest.id)
     order by prior.checked_at desc, prior.id desc limit 1`,
    [start.checkId, start.id, start.userId],
  );
  return rows[0]?.report;
}

/** Reserve the send before contacting Discord. An ambiguous delivery must not be retried. */
export async function claimDiscordDelivery(db: Db, start: CheckStart, settings?: StoredDiscord): Promise<boolean> {
  const { rows } = await db.query(
    `update plan_check c set discord_attempted_at = now() from saved_plan p
     where c.id = $1 and c.plan_id = p.id and p.id = $2 and p.user_id = $3
       and p.watched and c.revision = p.revision and c.trigger = 'daily'
       and c.report is not null and c.discord_attempted_at is null
       and (not $4::boolean or (p.discord_enabled is not distinct from $5::boolean
           and p.discord_webhook is not distinct from $6::text))
     returning c.id`,
    [start.checkId, start.id, start.userId, !!settings, settings?.enabled ?? null, settings?.webhook ?? null],
  );
  return rows.length === 1;
}

/** Sign-ins that ran out, which nothing else removes if no one looks them up. */
export async function removeExpired(db: Db): Promise<void> {
  await db.query('delete from "verification" where "expiresAt" < now()');
  await db.query('delete from "session" where "expiresAt" < now()');
}

/** Saves what a check found. Undefined when the plan was deleted while it ran. */
export async function recordCheck(
  db: Db,
  start: CheckStart,
  trigger: HistoryEntry["trigger"],
  outcome: Outcome,
): Promise<HistoryEntry | undefined> {
  const { rows } = await db.query(
    `insert into plan_check (plan_id, revision, checked_at, trigger, report, error, id)
     select id, $3, $4::timestamptz, $5, ($6::text)::json, $7, $8::uuid from saved_plan where id = $1 and user_id = $2
     on conflict (id) do update set id = excluded.id
     returning id, checked_at, trigger, report, error`,
    [
      start.id,
      start.userId,
      start.revision,
      start.startedAt,
      trigger,
      "report" in outcome ? stored(outcome.report) : null,
      "error" in outcome ? outcome.error : null,
      start.checkId,
    ],
  );
  if (!rows[0]) return undefined;
  // The newest good check stays however many failures follow it.
  await db.query(
    `delete from plan_check where id in (
       select c.id from plan_check c join saved_plan p on p.id = c.plan_id
       where p.id = $1 and p.user_id = $2
       order by (c.id = (
         select id from plan_check where plan_id = $1 and report is not null order by checked_at desc, id desc limit 1
       )) is true desc, c.checked_at desc, c.id desc
       offset $3
     )`,
    [start.id, start.userId, MAX_HISTORY],
  );
  return entry(rows[0]);
}

/** Whether the database can hold every string: it refuses NUL and half of a surrogate pair. */
export function storable(value: unknown): boolean {
  let good = true;
  JSON.stringify(value, (_, item) => {
    if (typeof item === "string" && (item.includes("\0") || !item.isWellFormed())) good = false;
    return item;
  });
  return good;
}

// A report can hold provider names cut in the middle of a character, which must not lose the whole check.
function stored(value: unknown): string {
  return JSON.stringify(value, (_, item) =>
    typeof item === "string" ? item.toWellFormed().replaceAll("\0", "") : item,
  );
}

/** Validated again, in case what counts as a plan has changed since it was saved. */
function readPlan(value: unknown): Plan {
  const checked = validatePlan(value);
  return checked.ok ? checked.plan : (value as Plan);
}

function checkStart(row: any): CheckStart {
  return {
    checkId: randomUUID(),
    id: row.id,
    userId: row.user_id,
    plan: readPlan(row.plan),
    revision: row.revision,
    startedAt: row.started_at,
  };
}

function summary(row: any): PlanSummary {
  const report = row.report as PlanReport | null;
  return {
    id: row.id,
    name: row.plan.name,
    watched: row.watched,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    revision: row.revision,
    ...(row.missed && { missed: row.missed.toISOString() }),
    // A failed check has no report, and then there is no latest result at all.
    ...(report && !row.missed && {
      latest: { checkedAt: row.checked_at.toISOString(), counts: counts(report), affected: report.affected.length },
    }),
  };
}

function counts({ results }: PlanReport): StatusCounts {
  const total: Record<Status, number> = { holds: 0, at_risk: 0, broken: 0, unchecked: 0 };
  for (const { status } of results) total[status] += 1;
  return total;
}

function entry(row: any): HistoryEntry {
  return {
    id: row.id,
    checkedAt: row.checked_at.toISOString(),
    trigger: row.trigger,
    ...(row.report ? { report: row.report } : { error: row.error }),
  };
}
