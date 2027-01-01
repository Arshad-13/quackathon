"use client";

import { useState } from "react";
import type { Assumption, Plan } from "../../../src/types.ts";
import type { PlanPreview } from "../../../src/parsing/extraction.ts";
import { checkers } from "../../../src/checkers/index.ts";
import { validatePlan } from "../../../src/plan/validate.ts";
import { AssumptionEditor } from "./AssumptionEditor";
import s from "./builder.module.css";

function limitUnit({ type, input }: Assumption) {
  if (type === "weather") return " mm";
  if (type === "road_distance") return " km";
  if (type === "exchange_rate") return ` ${input.quote} per ${input.base}`;
  return "";
}

export function ParsePlan({ accept }: { accept: (plan: Plan) => void }) {
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<PlanPreview>();
  const [editing, setEditing] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const plan = preview?.plan;

  function update(next: Plan) {
    setPreview((current) => current && { ...current, plan: next });
    setError("");
  }
  function remove(id: string) {
    if (!plan) return;
    update({
      ...plan,
      assumptions: plan.assumptions.filter((item) => item.id !== id),
      parts: plan.parts.filter((part) => part.id !== id)
        .map((part) => ({ ...part, dependsOn: part.dependsOn.filter((dependency) => dependency !== id) })),
    });
  }
  async function extract() {
    setError("");
    setBusy(true);
    setPreview(undefined);
    setEditing("");
    try {
      const response = await fetch("/api/parse-plan", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }),
      });
      const data = await response.json();
      if (response.ok) setPreview(data);
      else setError(typeof data.error === "string" ? data.error : "Could not extract a plan.");
    } catch {
      setError("Could not extract a plan. Try again or add assumptions manually.");
    } finally {
      setBusy(false);
    }
  }
  function confirm() {
    const checked = validatePlan(plan);
    if (!checked.ok) return setError(checked.problems.join(". "));
    for (const a of checked.plan.assumptions) {
      const problem = checkers[a.type].validate(a.input);
      if (problem) return setError(problem);
    }
    accept(checked.plan);
  }
  return (
    <>
      <h2>Start with a written plan</h2>
      <form className={s.written} onSubmit={(event) => { event.preventDefault(); void extract(); }}>
        <label htmlFor="written-plan">Describe your plan and what needs to be true.</label>
        <textarea id="written-plan" className={s.prose} rows={6} maxLength={4000} required disabled={busy}
          value={text} onChange={(event) => {
            setText(event.target.value);
            setPreview(undefined);
            setEditing("");
            setError("");
          }}
          placeholder="We’re visiting Pune. Rainfall can be at most 10 mm over three days." />
        <p>Your text is sent to an AI service, which suggests the checks. Please don&apos;t paste anything confidential.</p>
        <button className="secondary" disabled={busy || !text.trim()}>
          {busy ? "Extracting…" : preview ? "Extract again" : "Extract assumptions"}
        </button>
      </form>
      {busy && <p role="status">Looking for assumptions and connections…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!!preview?.questions.length && (
        <section className={s.questions} aria-label="Clarifications">
          <h3>Needs clarification</h3>
          <p>Update the text and extract again, or use the suggestions that are ready.</p>
          <ul>{preview.questions.map((question) => <li key={question}>{question}</li>)}</ul>
        </section>
      )}
      {plan && (
        <section aria-label="Plan preview">
          <h3>Review suggestions</h3>
          <label>
            Plan name
            <input className={s.search} value={plan.name} maxLength={100}
              onChange={(event) => update({ ...plan, name: event.target.value })} />
          </label>
          <h4>Assumptions</h4>
          {!plan.assumptions.length && <p>Extract again to add suggestions.</p>}
          {plan.assumptions.map((a) => (
            <div key={a.id} className={s.suggestion}>
              <strong>{checkers[a.type].label}</strong>
              <p>{a.statement}</p>
              <p>{checkers[a.type].fields.map((field) => field.label + " · " + a.input[field.name]).join(" / ")}</p>
              <p>{checkers[a.type].limit.kind === "number"
                ? `${a.limit.op === "<=" ? "At most" : "At least"} ${a.limit.value}${limitUnit(a)}`
                : checkers[a.type].limit.label}</p>
              <div className="actions">
                <button type="button" aria-label={`Edit ${a.statement}`}
                  onClick={() => setEditing(editing === a.id ? "" : a.id)}>Edit</button>
                <button type="button" aria-label={`Remove ${a.statement}`}
                  onClick={() => { remove(a.id); setEditing(""); }}>Remove</button>
              </div>
              {editing === a.id && <AssumptionEditor type={a.type} old={a} save={(next: Assumption) => {
                update({ ...plan, assumptions: plan.assumptions.map((item) => item.id === next.id ? next : item) });
                setEditing("");
              }} />}
            </div>
          ))}
          {!!plan.parts.length && <h4>Plan parts</h4>}
          {plan.parts.map((part) => (
            <div key={part.id} className={s.suggestion}>
              <label>
                Part name
                <input className={s.search} value={part.name} maxLength={100}
                  onChange={(event) => update({ ...plan, parts: plan.parts.map((item) =>
                    item.id === part.id ? { ...item, name: event.target.value } : item) })} />
              </label>
              <fieldset>
                <legend>Depends on</legend>
                {[...plan.assumptions, ...plan.parts].filter((item) => item.id !== part.id).map((item) => (
                  <label key={item.id}>
                    <input type="checkbox" checked={part.dependsOn.includes(item.id)} onChange={(event) => {
                      const dependsOn = event.target.checked ? [...part.dependsOn, item.id]
                        : part.dependsOn.filter((id) => id !== item.id);
                      update({ ...plan, parts: plan.parts.map((candidate) =>
                        candidate.id === part.id ? { ...candidate, dependsOn } : candidate) });
                    }} />
                    {"name" in item ? item.name : item.statement}
                  </label>
                ))}
              </fieldset>
              <button type="button" onClick={() => remove(part.id)}>Remove part</button>
            </div>
          ))}
          <button className="cta" disabled={!plan.assumptions.length || !!editing} onClick={confirm}>
            Use suggested plan
          </button>
        </section>
      )}
    </>
  );
}
