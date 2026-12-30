"use client";
import { useEffect, useMemo, useState } from "react";
import type { PlanReport, Status, CheckResult } from "../../../src/types.ts";
import { sampleReport } from "../../../src/samples/report.ts";
import { findAffected } from "../../../src/plan/ripple.ts";
import { checkers } from "../../../src/checkers/index.ts";
import { Badge, statuses } from "../checks";
import { Connections } from "../Connections";
import { useIsland } from "../Workspace";
import { STATUS_WORDS } from "../../status-label";
import { Evidence, Trace, dateText } from "./Evidence";
import s from "./report.module.css";

// Local what-if values never replace the plan or server report.
function preview(report: PlanReport, limits: Map<string, number>) {
  if (!limits.size) return report;
  const assumptions = report.plan.assumptions.map((a) =>
    limits.has(a.id) ? { ...a, limit: { ...a.limit, value: limits.get(a.id)! } } : a,
  );
  const results = report.results.map((r, i): CheckResult => {
    const bound = limits.get(r.assumptionId);
    if (bound === undefined || r.status === "unchecked" || typeof r.actual !== "number") return r;
    const max = assumptions[i].limit.op === "<=";
    const outside = max ? r.actual > bound : r.actual < bound;
    const close = max && bound > 0 && r.actual / bound >= 0.9 - 1e-9;
    return { ...r, status: outside ? "broken" : close ? "at_risk" : "holds" };
  });
  const plan = { ...report.plan, assumptions };
  return { ...report, plan, results, affected: findAffected(plan, results) };
}
export function Report({
  report,
  previous,
  stale,
  edited,
}: {
  report: PlanReport;
  previous?: PlanReport;
  stale?: boolean;
  edited?: boolean;
}) {
  const { setActivity } = useIsland();
  const [filter, setFilter] = useState<Status>(),
    [open, setOpen] = useState(""),
    [focus, setFocus] = useState("");
  const [limits, setLimits] = useState(new Map<string, number>());
  const { plan, results, affected } = useMemo(() => preview(report, limits), [report, limits]);
  const counts = useMemo(
    () =>
      Object.fromEntries(
        statuses.map((status) => [status, results.filter((r) => r.status === status).length]),
      ),
    [results],
  );
  const demo = report.checkedAt === sampleReport.checkedAt;
  const current = JSON.stringify(previous?.plan) === JSON.stringify(report.plan);
  const previewing = limits.size > 0;
  const verdict = counts.broken
    ? "Review needed"
    : counts.unchecked
      ? "Incomplete"
      : counts.at_risk
        ? "At risk"
        : "Verified";
  useEffect(() => {
    setActivity(
      <div className={s.quick}>
        {statuses.map((status) => (
          <button
            key={status}
            aria-label={counts[status] + " " + STATUS_WORDS[status] + ", filter"}
            aria-pressed={filter === status}
            onClick={() => {
              setFilter((f) => (f === status ? undefined : status));
              document.getElementById("evidence")?.scrollIntoView();
            }}
          >
            <Badge status={status} short />
            {counts[status]}
          </button>
        ))}
      </div>,
    );
    return () => setActivity(null);
  }, [counts, setActivity, filter]);
  function trial(id: string, n?: number) {
    const next = new Map(limits);
    if (n === undefined) next.delete(id);
    else next.set(id, n);
    setFilter(undefined);
    setLimits(next);
    setFocus(id);
    document.getElementById("impact")?.scrollIntoView();
  }
  const affectedCount = affected.length;
  return (
    <div className={s.report}>
      <header className="row">
        <div>
          <span className="label">
            {previewing ? "Scenario preview" : demo ? "Sample report" : "Verification report"} /{" "}
            {dateText(report.checkedAt)}
          </span>
          <h1>{plan.name}</h1>
          <p>
            {counts.holds} of {results.length} hold · {affectedCount} plan{" "}
            {affectedCount === 1 ? "part" : "parts"} affected
          </p>
        </div>
        <div className={s.seal}>{previewing ? "Preview" : stale ? "Not updated" : verdict}</div>
      </header>
      {edited && (
        <p className={s.demo} role="status">
          You&apos;ve changed this plan since this check. Choose Edit plan, then Check plan, to check the
          changes.
        </p>
      )}
      {demo && (
        <p className={s.demo}>
          These readings are examples for each check type. Live verification is pending.
        </p>
      )}
      {previewing && (
        <p className={s.demo}>
          Scenario preview · Your plan is unchanged.{" "}
          <button onClick={() => setLimits(new Map())}>Reset limits</button>
        </p>
      )}
      <div className={s.counts}>
        {statuses.map((status) => (
          <button
            key={status}
            aria-pressed={status === filter}
            onClick={() => {
              setFilter(status === filter ? undefined : status);
              document.getElementById("evidence")?.scrollIntoView();
            }}
          >
            <strong>{counts[status]}</strong>
            <Badge status={status} />
          </button>
        ))}
      </div>
      <section id="impact" className={s.impact}>
        <div>
          <h2>The ripple effect</h2>
          {!plan.parts.length ? (
            <p>Add parts in the builder to trace the impact of a broken assumption.</p>
          ) : !affectedCount ? (
            <p>No broken assumptions reach your plan parts.</p>
          ) : (
            <p>Select an affected part to trace its dependencies.</p>
          )}
          {affected.map((item) => (
            <button
              key={item.partId}
              aria-pressed={focus === item.partId}
              onClick={() => setFocus(focus === item.partId ? "" : item.partId)}
            >
              {plan.parts.find((p) => p.id === item.partId)?.name}
              <small>
                {item.because.map((id) => plan.assumptions.find((a) => a.id === id)?.statement).join(" · ")}
              </small>
            </button>
          ))}
        </div>
        {!!plan.parts.length && (
          <Connections
            plan={plan}
            results={results}
            focus={focus}
            select={(id) => {
              setFocus(id);
              if (plan.assumptions.some((a) => a.id === id)) {
                setOpen(id);
                setFilter(undefined);
                requestAnimationFrame(() =>
                  document.getElementById("reading-" + id)?.scrollIntoView({ block: "center" }),
                );
              }
            }}
          />
        )}
      </section>
      <div className="row" id="evidence">
        <h2>Evidence</h2>
        <select
          aria-label="Filter results"
          value={filter ?? ""}
          onChange={(e) => setFilter((e.target.value as Status) || undefined)}
        >
          <option value="">All checks</option>
          {statuses.map((status) => (
            <option key={status} value={status}>
              {STATUS_WORDS[status]}
            </option>
          ))}
        </select>
      </div>
      {filter && !counts[filter] && <p>No checks with this status.</p>}
      {plan.assumptions.map((a, i) =>
        filter && results[i].status !== filter ? null : (
          <div id={"reading-" + a.id} key={a.id}>
            <Evidence
              a={a}
              r={results[i]}
              previous={current ? previous?.results[i] : undefined}
              checkedLimit={report.plan.assumptions[i].limit.value}
              changed={limits.has(a.id)}
              open={open === a.id}
              toggle={() => setOpen(open === a.id ? "" : a.id)}
              simulate={(n) => trial(a.id, n)}
              reset={() => trial(a.id)}
            />
          </div>
        ),
      )}
      <details className={s.trail}>
        <summary>How Produck did this</summary>
        {demo && <p>Sample execution trace, including simulated retries and failures.</p>}
        {report.results.map((r, i) => (
          <Trace
            key={r.assumptionId}
            result={r}
            label={i + 1 + ". " + checkers[plan.assumptions[i].type].label}
          />
        ))}
      </details>
    </div>
  );
}
