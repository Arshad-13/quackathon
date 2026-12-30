import type { Assumption, CheckResult, Value } from "../../../src/types.ts";
import { checkers } from "../../../src/checkers/index.ts";
import { Badge, CheckIcon } from "../checks";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { shown } from "./reading.ts";
import s from "./report.module.css";

function valueText(value: Value | undefined, limit: Value, unit?: string) {
  if (value === undefined) return "Unavailable";
  if (typeof value === "boolean") return value ? "Retracted" : "Not retracted";
  const text = typeof value === "number" ? shown(value, limit) : value;
  return String(text) + (unit ? " " + unit : "");
}
export function dateText(iso: string) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
export function Evidence({
  a,
  r,
  previous,
  checkedLimit,
  open,
  toggle,
  simulate,
  reset,
  changed,
}: {
  a: Assumption;
  r: CheckResult;
  previous?: CheckResult;
  /** The plan's own limit, which the previous reading was judged by, even during a trial. */
  checkedLimit: Value;
  open: boolean;
  toggle: () => void;
  simulate: (v: number) => void;
  reset: () => void;
  changed: boolean;
}) {
  const checker = checkers[a.type];
  const limit = a.limit.value;
  const numerical =
    checker.limit.kind === "number" && typeof limit === "number" && typeof r.actual === "number";
  const bound = Number(limit),
    actual = Number(r.actual);
  const range = Math.max(Math.abs(bound), Math.abs(actual), 0.001) * 1.14;
  const low = Math.min(actual, bound, 0);
  const position = (v: number) => (100 * (v - low)) / (range - low) + "%";
  const unit = r.unit ?? "";
  return (
    <article className={s.evidence}>
      <button className={s.summary} onClick={toggle} aria-expanded={open}>
        <CheckIcon type={a.type} />
        <span>
          <small>{checker.label}</small>
          {a.statement}
        </span>
        <span>
          <small>Reading</small>
          {valueText(r.actual, limit, r.unit)}
        </span>
        <span>
          <small>{changed ? "Trial limit" : "Limit"}</small>
          {checker.limit.kind === "fixed"
            ? checker.limit.label
            : (a.limit.op === "<=" ? "At most " : "At least ") + limit + " " + unit}
        </span>
        <Badge status={r.status} />
        <ChevronDown />
      </button>
      {numerical && (
        <div
          className={s.scale}
          data-status={r.status}
          data-type={a.type}
          aria-label={"Reading " + shown(actual, bound) + " against " + bound}
        >
          <span style={{ width: position(actual) }} />
          <i style={{ left: position(bound) }} />
          <b style={{ left: position(actual) }} />
        </div>
      )}
      {r.reason && <p className="error">{r.reason}</p>}
      <div className={s.source}>
        {r.source && (
          <a title={r.matched} href={r.source.url} target="_blank" rel="noreferrer">
            {r.source.name} <ArrowUpRight />
          </a>
        )}
        <small>{dateText(r.checkedAt)}</small>
        {previous && (
          <small>
            Previous reading · {valueText(previous.actual, checkedLimit, previous.unit)}{" "}
            <Badge status={previous.status} />
          </small>
        )}
      </div>
      {open && (
        <div className={s.more}>
          {r.matched && <p>Source match · {r.matched}</p>}
          <p>{checker.fields.map((f) => f.label + " — " + a.input[f.name]).join(" · ")}</p>
          {numerical && (
            <form
              className="actions"
              onSubmit={(e) => {
                e.preventDefault();
                simulate(Number(new FormData(e.currentTarget).get("value")));
              }}
            >
              <label>
                What if the limit were{" "}
                <input
                  type="number"
                  step="any"
                  required
                  name="value"
                  defaultValue={bound}
                  aria-label="Trial limit"
                />{" "}
                {unit}?
              </label>
              <button className="secondary">Preview impact</button>
              {changed && (
                <button type="button" onClick={reset}>
                  Reset
                </button>
              )}
            </form>
          )}
        </div>
      )}
    </article>
  );
}
export function Trace({ result, label }: { result: CheckResult; label: string }) {
  return (
    <details>
      <summary>
        {label} · {result.trace.length} steps
      </summary>
      <ol className={s.trace}>
        {result.trace.map((step, i) => (
          <li key={i}>
            <div className="row">
              <strong>
                {step.action === "search" ? "Search" : "Execute"} · {step.service ?? "Produck"}
              </strong>
              <span>
                {step.outcome} / {step.ms} ms
              </span>
            </div>
            <p>{step.need}</p>
            {step.message && <p>{step.message}</p>}
            {step.routeId && <code>{step.routeId}</code>}
          </li>
        ))}
      </ol>
    </details>
  );
}
