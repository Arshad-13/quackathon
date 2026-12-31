import type { PlanDetail } from "../../../src/accounts/types.ts";
import { samePlan } from "./history.ts";

/**
 * What the saved plan's page may show as current. `unconfirmed` is the id of the newest check ("" for none)
 * at the time a manual check failed in the browser.
 */
export function planView({ plan, history }: PlanDetail, unconfirmed?: string) {
  const newest = history[0];
  const at = history.findIndex((e) => e.error === undefined && e.report);
  const shown = history[at];
  const report = shown?.report;
  const failed = newest?.error;
  const missed = plan.missed;
  // A newer entry after reloading means the server did finish that check.
  const interrupted = unconfirmed !== undefined && (newest?.id ?? "") === unconfirmed;
  const edited = !report
    ? undefined
    : !samePlan(report.plan, plan.plan)
      ? ("earlier" as const)
      : !plan.latest && failed === undefined && !missed
        ? ("again" as const)
        : undefined;
  return {
    shown,
    report,
    previous: report && history.slice(at + 1).find((e) => e.report)?.report,
    newest,
    failed,
    missed,
    interrupted,
    edited,
    // The server only reports a missed check when nothing newer was saved. The report's own time can't tell:
    // it is when that check ended, which may be after the missed one began.
    stale: interrupted || failed !== undefined || !!missed || edited !== undefined,
  };
}
