import type {
  Account,
  DiscordSettings,
  HistoryEntry,
  PlanChange,
  PlanDetail,
  PlanSummary,
  StatusCounts,
} from "../../../src/accounts/types.ts";
import { validatePlan } from "../../../src/plan/validate.ts";
import type { Plan } from "../../../src/types.ts";
import { isReport } from "../results/check.ts";

const FAILED = "Something went wrong. Try again in a moment.";
const TOO_LONG = "That took too long. Try again.";
const OFFLINE = "Couldn't reach FactLock. Check your connection and try again.";
const QUICK_MS = 15_000;
const CHECK_MS = 65_000;

/** A refusal with words for the visitor. `status` is 0 when the reply made no sense. */
export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string";
const isTime = (v: unknown) => isText(v) && !Number.isNaN(Date.parse(v));
const isCount = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0;

export function isAccount(v: unknown): v is Account {
  if (!isObject(v)) return false;
  if (v.enabled === false) return true;
  const { providers, user } = v;
  return (
    v.enabled === true &&
    Array.isArray(providers) &&
    providers.every((p) => p === "github" || p === "google") &&
    (user === null ||
      (isObject(user) && isText(user.name) && (user.image === undefined || isText(user.image))))
  );
}

const isCounts = (v: unknown): v is StatusCounts =>
  isObject(v) && ["holds", "at_risk", "broken", "unchecked"].every((key) => isCount(v[key]));

export function isSummary(v: unknown): v is PlanSummary {
  if (!isObject(v)) return false;
  const { latest } = v;
  return (
    isText(v.id) &&
    v.id !== "" &&
    isText(v.name) &&
    typeof v.watched === "boolean" &&
    isCount(v.revision) &&
    (v.missed === undefined || isTime(v.missed)) &&
    isTime(v.createdAt) &&
    isTime(v.updatedAt) &&
    (latest === undefined ||
      (isObject(latest) && isTime(latest.checkedAt) && isCounts(latest.counts) && isCount(latest.affected)))
  );
}

/** A check has a report or an error, never both: a failed one must not look like a result. */
export function isEntry(v: unknown): v is HistoryEntry {
  if (!isObject(v) || !isText(v.id) || !isTime(v.checkedAt)) return false;
  if (v.trigger !== "daily" && v.trigger !== "manual") return false;
  return v.error === undefined ? isReport(v.report) : isText(v.error) && v.report === undefined;
}

const isPlanList = (v: unknown): v is { plans: PlanSummary[] } =>
  isObject(v) && Array.isArray(v.plans) && v.plans.every(isSummary);

/** A check with a report that can't be read stays in the history as a failed one, never as a result. */
function readable(v: unknown): unknown {
  if (isEntry(v) || !isObject(v)) return v;
  const { id, checkedAt, trigger } = v;
  return { id, checkedAt, trigger, error: "This result can't be shown." };
}

export function isDetail(v: unknown): v is PlanDetail {
  return (
    isObject(v) &&
    isSummary(v.plan) &&
    validatePlan((v.plan as Obj).plan).ok &&
    Array.isArray(v.history) &&
    v.history.every(isEntry)
  );
}

type Options = { method?: string; body?: unknown; ms?: number };

async function call(path: string, send: typeof fetch, options: Options = {}) {
  const { method = "GET", body, ms = QUICK_MS } = options;
  const response = await send(path, {
    method,
    cache: "no-store",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(ms),
  });
  // Read as text first, so a lost connection or a timeout isn't mistaken for a bad reply.
  const text = await response.text();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {}
  if (!response.ok) {
    const reason = isObject(data) && isText(data.error) ? data.error.trim() : "";
    throw new ApiError(reason || FAILED, response.status);
  }
  return { status: response.status, data };
}

async function read<T>(
  is: (v: unknown) => v is T,
  path: string,
  send: typeof fetch,
  options?: Options,
): Promise<T> {
  const { data } = await call(path, send, options);
  if (!is(data)) throw new ApiError(FAILED, 0);
  return data;
}

const planPath = (id: string) => "/api/plans/" + encodeURIComponent(id);

export const getAccount = (send = fetch) => read(isAccount, "/api/account", send);
export const listPlans = async (send = fetch) => (await read(isPlanList, "/api/plans", send)).plans;
export const createPlan = (plan: Plan, send = fetch) =>
  read(isSummary, "/api/plans", send, { method: "POST", body: { plan } });
export const changePlan = (id: string, change: PlanChange, send = fetch) =>
  read(isSummary, planPath(id), send, { method: "PATCH", body: change });
export async function getPlan(id: string, send = fetch): Promise<PlanDetail> {
  const { data } = await call(planPath(id), send);
  const detail =
    isObject(data) && Array.isArray(data.history) ? { ...data, history: data.history.map(readable) } : data;
  if (!isDetail(detail)) throw new ApiError(FAILED, 0);
  return detail;
}
export const checkPlan = (id: string, send = fetch) =>
  read(isEntry, planPath(id) + "/check", send, { method: "POST", ms: CHECK_MS });
export async function deletePlan(id: string, send = fetch): Promise<void> {
  const { status } = await call(planPath(id), send, { method: "DELETE" });
  if (status !== 204) throw new ApiError(FAILED, 0);
}

function isDiscordSettings(value: unknown): value is DiscordSettings {
  return isObject(value) && typeof value.available === "boolean" && typeof value.configured === "boolean"
    && typeof value.enabled === "boolean" && typeof value.ready === "boolean"
    && (value.service === null || value.service === "discord" || value.service === "slack");
}

export const getDiscord = (id: string, send = fetch) =>
  read(isDiscordSettings, planPath(id) + "/discord", send);
export const changeDiscord = (id: string, enabled: boolean, webhookUrl?: string, send = fetch) =>
  read(isDiscordSettings, planPath(id) + "/discord", send, { method: "PATCH", body: { enabled, webhookUrl } });
export const removeDiscord = (id: string, send = fetch) =>
  read(isDiscordSettings, planPath(id) + "/discord", send, { method: "DELETE" });
export async function testDiscord(id: string, send = fetch): Promise<void> {
  const { data } = await call(planPath(id) + "/discord", send, { method: "POST" });
  if (!isObject(data) || data.sent !== true) throw new ApiError(FAILED, 0);
}

export const statusOf = (error: unknown) => (error instanceof ApiError ? error.status : 0);

/** What to tell the visitor. Never the raw text of an unexpected error. */
export function problemText(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if ((error as Error | undefined)?.name === "TimeoutError") return TOO_LONG;
  if (error instanceof TypeError) return OFFLINE;
  return FAILED;
}
