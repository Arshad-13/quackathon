import type { Status } from "../../../src/types.ts";

export const REPORT_FILE = "factlock-results.json";
export const REPORT_MAX_BYTES = 4096;
export const STALE_MS = 36 * 60 * 60 * 1000;

export type DailyReport = { version: 1; checkedAt: string; results: Status[] };
/** Saved by the workflow when a run produces no results, so an old green badge can't stay. */
export type FailedReport = { version: 1; checkedAt: string; failed: true };

export function isStatus(value: unknown): value is Status {
  return value === "holds" || value === "at_risk" || value === "broken" || value === "unchecked";
}

export function isReportDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value;
}

export function readDailyReport(value: unknown): DailyReport | FailedReport | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const { version, checkedAt, results, failed } = value as Record<string, unknown>;
  if (version !== 1 || !isReportDate(checkedAt)) return;
  // A report that mentions failure is never read as results.
  if (Object.hasOwn(value, "failed")) {
    if (failed !== true || Object.keys(value).length !== 3) return;
    return { version, checkedAt, failed };
  }
  if (!Array.isArray(results) ||
      results.length < 1 || results.length > 10 || !Array.from(results).every(isStatus)) return;
  return { version, checkedAt, results };
}
