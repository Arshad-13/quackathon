import assert from "node:assert/strict";
import { test } from "node:test";
import { planView } from "../../app/components/account/view.ts";
import type { HistoryEntry, PlanDetail, SavedPlan } from "../../src/accounts/types.ts";
import { sampleReport } from "../../src/samples/report.ts";

const at = sampleReport.checkedAt;
const later = new Date(Date.parse(at) + 3_600_000).toISOString();
const good: HistoryEntry = { id: "c1", checkedAt: at, trigger: "manual", report: sampleReport };
const latest = { checkedAt: at, counts: { holds: 0, at_risk: 0, broken: 0, unchecked: 0 }, affected: 0 };
function detail(plan: Partial<SavedPlan> = {}, history: HistoryEntry[] = [good]): PlanDetail {
  const base = { id: "p1", name: "Trip", watched: true, createdAt: at, updatedAt: at, revision: 1 };
  return { plan: { ...base, plan: sampleReport.plan, latest, ...plan }, history };
}

test("a current check is not marked as old", () => {
  const view = planView(detail());
  assert.equal(view.stale, false);
  assert.equal(view.edited, undefined);
});

test("a check that failed in the browser marks the report old until a newer one arrives", () => {
  assert.equal(planView(detail(), "c1").stale, true);
  assert.equal(planView(detail(), "c1").interrupted, true);
  const newer = { ...good, id: "c2" };
  assert.equal(planView(detail({}, [newer, good]), "c1").stale, false);
});

test("a daily check that didn't finish marks an older report old, without blaming an edit", () => {
  const view = planView(detail({ latest: undefined, missed: later }));
  assert.equal(view.stale, true);
  assert.equal(view.edited, undefined);
});

test("a missed daily check marks the report old even if that report ended after it began", () => {
  const earlier = new Date(Date.parse(at) - 60_000).toISOString();
  assert.equal(planView(detail({ latest: undefined, missed: earlier })).stale, true);
});

test("edited and edited back is not called an earlier version", () => {
  assert.equal(planView(detail({ latest: undefined })).edited, "again");
  const plan = structuredClone(sampleReport.plan);
  plan.name = "Another";
  const view = planView(detail({ latest: undefined, plan }));
  assert.equal(view.edited, "earlier");
  assert.equal(view.stale, true);
});

test("a failed newest check leaves the older report marked old", () => {
  const failed: HistoryEntry = { id: "c2", checkedAt: later, trigger: "daily", error: "Failed" };
  const view = planView(detail({ latest: undefined }, [failed, good]));
  assert.equal(view.stale, true);
  assert.equal(view.shown, good);
  assert.equal(view.edited, undefined);
});
