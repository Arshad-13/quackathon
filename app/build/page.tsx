"use client";
import { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Plus, Download, Upload, ArrowUpRight, Trash2, X, Pencil } from "lucide-react";
import type { Assumption, AssumptionType, Plan, PlanPart } from "../../src/types.ts";
import { samplePlan } from "../../src/samples/plan.ts";
import { loadPlan, savePlan } from "../../src/plan/store.ts";
import { readPlanFile, writePlanFile } from "../../src/plan/file.ts";
import { validatePlan } from "../../src/plan/validate.ts";
import { checkers } from "../../src/checkers/index.ts";
import { useIsland } from "../components/Workspace";
import { Connections } from "../components/Connections";
import { DRAFT_KEY, forgetReport } from "../components/results/check.ts";
import { CheckIcon } from "../components/checks";
import { AssumptionEditor, Picker } from "../components/builder/AssumptionEditor";
import { SavePlan } from "../components/account/SavePlan";
import { clearLink, takeOver, writeLink } from "../components/account/link.ts";
import s from "../components/builder/builder.module.css";

const fresh: Plan = { version: 1, name: "Untitled plan", assumptions: [], parts: [] };
type Panel =
  | { kind: "choose" }
  | { kind: "edit"; type: AssumptionType; old?: Assumption }
  | { kind: "part"; part: PlanPart }
  | { kind: "replace"; next: Plan; link?: string };
/** `lost` means there is a draft that can't be read, which must not be replaced unasked. */
function restore(): { plan: Plan; lost?: boolean } {
  const draft = localStorage.getItem(DRAFT_KEY);
  if (draft) {
    const parsed = readPlanFile(draft);
    if (parsed.ok) return { plan: parsed.plan };
    let empty;
    try {
      empty = JSON.parse(draft);
    } catch {
      return { plan: fresh, lost: true };
    }
    if (typeof empty?.name === "string" && !empty.name.trim()) {
      const unnamed = validatePlan({ ...empty, name: fresh.name });
      if (unnamed.ok) return { plan: { ...unnamed.plan, name: "" } };
    }
    if (typeof empty?.name === "string" && empty.assumptions?.length === 0 && Array.isArray(empty.parts)) {
      const check = validatePlan({
        ...empty,
        name: empty.name.trim() || fresh.name,
        assumptions: [{ ...samplePlan.assumptions[0], id: crypto.randomUUID() }],
      });
      if (check.ok) return { plan: { ...check.plan, name: empty.name, assumptions: [] } };
    }
  }
  return { plan: loadPlan() ?? fresh, lost: !!draft };
}
export default function Builder() {
  const [plan, setPlan] = useState<Plan>(fresh),
    [panel, setPanel] = useState<Panel>(),
    [error, setError] = useState("");
  const [dragging, setDragging] = useState(false),
    [saved, setSaved] = useState(false);
  const { notify } = useIsland();
  const router = useRouter(),
    file = useRef<HTMLInputElement>(null),
    dialog = useRef<HTMLDialogElement>(null);
  function change(next: Plan) {
    setPlan(next);
    setPanel(undefined);
    setError("");
    notify(null);
    try {
      localStorage.setItem(DRAFT_KEY, writePlanFile(next));
      setSaved(true);
      return true;
    } catch {
      setSaved(false);
      setError("Browser storage is unavailable. Download your plan to keep it.");
    }
  }
  /** A different plan takes over the draft, so it no longer belongs to the plan it was saved as. */
  function take(next: Plan, link?: string) {
    if (link) writeLink(link);
    else clearLink();
    change(next);
  }
  function replace(next: Plan, current = plan, link?: string) {
    const same = JSON.stringify(current) === JSON.stringify(next);
    if ((current.assumptions.length || current.parts.length) && !same)
      setPanel({ kind: "replace", next, link });
    else if (same && !link) change(next);
    else take(next, link);
  }
  useEffect(() => {
    let initial = fresh,
      lost: boolean | undefined;
    try {
      ({ plan: initial, lost } = restore());
      setSaved(!!localStorage.getItem(DRAFT_KEY));
      if (lost) {
        setError("Could not restore the saved draft.");
        clearLink();
      }
    } catch {
      setError("Could not restore the saved draft.");
    }
    setPlan(initial);
    const query = new URLSearchParams(location.search);
    const opened = takeOver();
    if (opened) {
      if (lost) setError("Could not restore the saved draft, so your saved plan did not replace it.");
      else replace(opened.plan, initial, opened.id);
    } else if (query.has("example")) {
      if (lost) setError("Could not restore the saved draft, so the example did not replace it.");
      else replace(samplePlan, initial);
      history.replaceState(history.state, "", "/build");
    } else if (query.has("check")) {
      const item = samplePlan.assumptions[Number(query.get("check"))];
      if (item && initial.assumptions.length < 10)
        setPanel({ kind: "edit", type: item.type, old: { ...item, id: crypto.randomUUID() } });
      else setError("Choose one of the six examples with room in your plan.");
      history.replaceState(history.state, "", "/build");
    }
  }, []);
  useEffect(() => {
    if (panel) {
      dialog.current?.showModal();
      dialog.current?.querySelector("input")?.focus();
    } else dialog.current?.close();
  }, [panel?.kind]);
  function checked() {
    const v = validatePlan(plan);
    if (!v.ok) {
      setError(v.problems.join(". "));
      return;
    }
    return v.plan;
  }
  function download() {
    const valid = checked();
    if (!valid) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([writePlanFile(valid)], { type: "application/json" }));
    a.download = "factlock.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  useEffect(() => {
    function action() {
      if (location.hash === "#import") document.getElementById("import")?.focus();
      if (location.hash === "#export") document.getElementById("export")?.focus();
    }
    action();
    window.addEventListener("hashchange", action);
    return () => window.removeEventListener("hashchange", action);
  }, []);
  async function read(f?: File) {
    if (!f) return;
    if (f.size > 400000) return setError("This file is too large to be a FactLock plan.");
    try {
      const v = readPlanFile(await f.text());
      if (v.ok) replace(v.plan);
      else setError(v.problems.join(". "));
    } catch {
      setError("Could not open that file.");
    }
  }
  // What "Check plan" would accept. Only such a plan can be saved.
  const valid = validatePlan(plan);
  const savable =
    valid.ok && valid.plan.assumptions.every((a) => !checkers[a.type].validate(a.input))
      ? valid.plan
      : undefined;
  function verify() {
    const valid = checked();
    if (!valid) return;
    for (const a of valid.assumptions) {
      const issue = checkers[a.type].validate(a.input);
      if (issue) return setError(checkers[a.type].label + " — " + issue);
    }
    try {
      savePlan(valid);
      forgetReport();
      router.push("/results");
    } catch {
      setError("Enable local storage to open the report.");
    }
  }
  function remove(id: string) {
    change({
      ...plan,
      assumptions: plan.assumptions.filter((a) => a.id !== id),
      parts: plan.parts
        .filter((p) => p.id !== id)
        .map((p) => ({ ...p, dependsOn: p.dependsOn.filter((d) => d !== id) })),
    });
    notify({ text: "Removed", undo: () => change(plan) });
  }
  function edit(id: string) {
    const a = plan.assumptions.find((a) => a.id === id);
    if (a) setPanel({ kind: "edit", type: a.type, old: a });
    else setPanel({ kind: "part", part: plan.parts.find((p) => p.id === id)! });
  }
  function connect(from: string, to: string) {
    change({
      ...plan,
      parts: plan.parts.map((p) =>
        p.id === to ? { ...p, dependsOn: Array.from(new Set([...p.dependsOn, from])) } : p,
      ),
    });
  }
  function save(a: Assumption) {
    const existing = plan.assumptions.some((item) => item.id === a.id);
    const stored = change({
      ...plan,
      assumptions: existing
        ? plan.assumptions.map((item) => (item.id === a.id ? a : item))
        : [...plan.assumptions, a],
    });
    if (stored) notify({ text: "Saved locally" });
  }
  return (
    <div
      className={"wrap " + s.desk}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void read(e.dataTransfer.files[0]);
      }}
    >
      {dragging && <div className={s.drop}>Drop factlock.json here</div>}
      <div className="row">
        <span className="label">Plan builder {saved && " / Saved locally"}</span>
        <div className="actions">
          <button onClick={() => replace(fresh)}>New plan</button>
          <button id="import" onClick={() => file.current?.click()}>
            <Upload /> Import
          </button>
          <input
            ref={file}
            hidden
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              void read(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <button id="export" onClick={download}>
            <Download /> Download
          </button>
        </div>
      </div>
      <div className={"row " + s.title}>
        <input
          aria-label="Plan name"
          maxLength={100}
          placeholder="Name your plan"
          value={plan.name}
          onFocus={(e) => e.target.select()}
          onChange={(e) => change({ ...plan, name: e.target.value })}
        />
        <button className="cta" onClick={verify}>
          Check plan <ArrowUpRight />
        </button>
      </div>
      {savable && <SavePlan plan={savable} linked />}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className={s.cols}>
        <section>
          <h2>Assumptions</h2>
          {!plan.assumptions.length && (
            <div className={s.empty}>
              <img width="96" alt="Pip the brass inspector" src="/pip.svg" />
              <p>What needs to be true for your plan to work?</p>
              <button onClick={() => replace(samplePlan)}>
                Try an example <ArrowUpRight />
              </button>
            </div>
          )}
          {plan.assumptions.map((a) => (
            <div key={a.id} className={s.entry}>
              <button onClick={() => edit(a.id)}>
                <CheckIcon type={a.type} />
                <span>
                  <small>{checkers[a.type].label}</small>
                  {a.statement}
                </span>
                <Pencil />
              </button>
              <button aria-label={"Remove " + a.statement} onClick={() => remove(a.id)}>
                <Trash2 />
              </button>
            </div>
          ))}
          <button
            className="secondary"
            disabled={plan.assumptions.length >= 10}
            onClick={() => setPanel({ kind: "choose" })}
          >
            <Plus /> Add assumption
          </button>
        </section>
        <section>
          <h2>Plan connections</h2>
          <p>
            Group checks under parts of your plan. Select a part to edit its dependencies, or drag a check
            onto it.
          </p>
          {(plan.parts.length > 0 || plan.assumptions.length > 0) && (
            <Connections plan={plan} connect={connect} select={edit} />
          )}
          <button
            className="secondary"
            disabled={plan.parts.length >= 10}
            onClick={() =>
              setPanel({ kind: "part", part: { id: crypto.randomUUID(), name: "", dependsOn: [] } })
            }
          >
            <Plus /> Add plan part
          </button>
        </section>
      </div>
      <dialog ref={dialog} className={s.modal} aria-label="Edit plan" onCancel={() => setPanel(undefined)}>
        <button className={s.close} aria-label="Close" onClick={() => setPanel(undefined)}>
          <X />
        </button>
        {panel?.kind === "choose" && <Picker choose={(type) => setPanel({ kind: "edit", type })} />}
        {panel?.kind === "edit" && <AssumptionEditor old={panel.old} type={panel.type} save={save} />}
        {panel?.kind === "replace" && (
          <>
            <h2>Replace your draft?</h2>
            <p>
              This will replace “{plan.name}” with “{panel.next.name}”.
            </p>
            <div className="actions">
              <button className="cta" onClick={() => take(panel.next, panel.link)}>
                Replace draft
              </button>
              <button onClick={() => setPanel(undefined)}>Cancel</button>
            </div>
          </>
        )}
        {panel?.kind === "part" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              const part = {
                id: panel.part.id,
                name: String(form.get("name")).trim(),
                dependsOn: form.getAll("links").map(String),
              };
              if (!part.name) return;
              change({
                ...plan,
                parts: panel.part.name
                  ? plan.parts.map((p) => (p.id === part.id ? part : p))
                  : [...plan.parts, part],
              });
            }}
          >
            <h2>Plan part</h2>
            <input
              className={s.search}
              name="name"
              aria-label="Part name"
              required
              pattern=".*\S.*"
              maxLength={100}
              defaultValue={panel.part.name}
              placeholder="Equipment budget"
            />
            <fieldset>
              <legend>Depends on</legend>
              {[...plan.assumptions, ...plan.parts]
                .filter((item) => item.id !== panel.part.id)
                .map((item) => (
                  <label key={item.id}>
                    <input
                      type="checkbox"
                      name="links"
                      value={item.id}
                      defaultChecked={panel.part.dependsOn.includes(item.id)}
                    />
                    {"name" in item ? item.name : item.statement}
                  </label>
                ))}
            </fieldset>
            <div className="row">
              <button className="cta">Save part</button>
              {panel.part.name && (
                <button type="button" onClick={() => remove(panel.part.id)}>
                  Remove part
                </button>
              )}
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
