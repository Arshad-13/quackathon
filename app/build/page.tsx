"use client";
import { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Plus, Download, Upload, ArrowUpRight, Trash2, X, Pencil, ClipboardPaste } from "lucide-react";
import type { Assumption, AssumptionType, Plan, PlanPart } from "../../src/types.ts";
import { samplePlan } from "../../src/samples/plan.ts";
import { loadPlan, savePlan } from "../../src/plan/store.ts";
import { readPlanFile, writePlanFile } from "../../src/plan/file.ts";
import { validatePlan } from "../../src/plan/validate.ts";
import { checkers } from "../../src/checkers/index.ts";
import { useIsland } from "../components/Workspace";
import { Connections } from "../components/Connections";
import { DRAFT_KEY, draftDiffers, forgetReport } from "../components/results/check.ts";
import { CheckIcon } from "../components/checks";
import { AssumptionEditor, Picker } from "../components/builder/AssumptionEditor";
import { ParsePlan } from "../components/builder/ParsePlan";
import { SavePlan } from "../components/account/SavePlan";
import { ReplaceDraft } from "../components/account/ReplaceDraft";
import { useAccount } from "../components/account/AccountProvider";
import { getPlan, statusOf } from "../components/account/api.ts";
import {
  UNLINK_EVENT,
  draftSession,
  draftText,
  nothingToLose,
  takeOver,
  type SavedLink,
} from "../components/account/draft.ts";
import s from "../components/builder/builder.module.css";

const fresh: Plan = { version: 1, name: "Untitled plan", assumptions: [], parts: [] };
type Panel =
  | { kind: "choose" }
  | { kind: "parse" }
  | { kind: "edit"; type: AssumptionType; old?: Assumption }
  | { kind: "part"; part: PlanPart }
  | { kind: "replace"; next: Plan; link?: SavedLink };
/** `lost` means there is a draft that can't be read, which must not be replaced unasked. */
function restore(draft: string | null): { plan: Plan; lost?: boolean } {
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
    [saved, setSaved] = useState(false),
    [link, setLink] = useState<SavedLink>(),
    [elsewhere, setElsewhere] = useState(false),
    [canParse, setCanParse] = useState(false);
  // This tab's own draft and link. Storage is only touched once the page is in the browser.
  const [session] = useState(() =>
    draftSession({
      getItem: (key) => localStorage.getItem(key),
      setItem: (key, value) => localStorage.setItem(key, value),
      removeItem: (key) => localStorage.removeItem(key),
    }),
  );
  const latest = useRef(plan);
  const { notify } = useIsland();
  const { expired } = useAccount();
  // Read after waiting for the server, when the values of the render that started it are old.
  const shown = useRef(panel),
    checking = useRef(false),
    gone = useRef(false),
    unreadable = useRef(false);
  shown.current = panel;
  const router = useRouter(),
    file = useRef<HTMLInputElement>(null),
    dialog = useRef<HTMLDialogElement>(null);
  function change(next: Plan, write = () => session.write(next)) {
    latest.current = next;
    setPlan(next);
    setPanel(undefined);
    setError("");
    notify(null);
    try {
      const stored = write();
      if (stored) unreadable.current = false;
      setLink(session.link);
      setSaved(stored);
      setElsewhere(!stored);
      return stored;
    } catch {
      setLink(session.link);
      setSaved(false);
      setError("Browser storage is unavailable. Download your plan to keep it.");
    }
  }
  /** A different plan takes over the draft, so it no longer belongs to the plan it was saved as. */
  function take(next: Plan, from?: SavedLink) {
    change(next, () => session.replace(next, from));
  }
  function replace(next: Plan, current = latest.current, from?: SavedLink) {
    if (checking.current) return;
    const same = JSON.stringify(current) === JSON.stringify(next);
    const written = current.assumptions.length || current.parts.length;
    if (written && !same) void askUnlessSaved(next, current, from);
    else if (written && !from) change(next);
    else take(next, from);
  }
  async function askUnlessSaved(next: Plan, current: Plan, from?: SavedLink) {
    checking.current = true;
    const asked = shown.current,
      held = session.link,
      before = draftText(current, held);
    const quiet =
      !unreadable.current &&
      (await nothingToLose({
        plan: current,
        link: held,
        example: samplePlan,
        savedCopy: (id) =>
          getPlan(id).then(
            (detail) => detail.plan.plan,
            (e) => {
              if (statusOf(e) === 401) expired();
              throw e;
            },
          ),
        unchanged: () => shown.current === asked && draftText(latest.current, session.link) === before,
      }));
    checking.current = false;
    if (gone.current) return;
    if (quiet) take(next, from);
    else setPanel({ kind: "replace", next, link: from });
  }
  function beginSave() {
    const finish = session.begin();
    return (to: SavedLink) => {
      if (!finish(to)) return;
      setLink(to);
      setElsewhere(!session.write(latest.current));
    };
  }
  /** Loads the draft another tab wrote, with its link. */
  function load() {
    try {
      const found = restore(session.open());
      unreadable.current = !!found.lost;
      if (found.lost) session.unlink();
      latest.current = found.plan;
      setPlan(found.plan);
      setLink(session.link);
      setSaved(true);
      setElsewhere(false);
      setPanel(undefined);
      setError(found.lost ? "Could not restore the saved draft." : "");
      // An "Undo" from before would put the old content over the loaded draft.
      notify(null);
    } catch {
      setError("Could not restore the saved draft.");
    }
  }
  useEffect(() => {
    fetch("/api/parse-plan")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((data) => setCanParse(data?.enabled === true))
      .catch(() => {});
  }, []);
  useEffect(() => {
    function changed(e: StorageEvent) {
      if (e.key !== DRAFT_KEY && e.key !== null) return;
      try {
        setElsewhere(!session.sync());
        setLink(session.link);
      } catch {}
    }
    function unlinked(e: Event) {
      session.unlink((e as CustomEvent<string | undefined>).detail);
      setLink(session.link);
    }
    window.addEventListener("storage", changed);
    window.addEventListener(UNLINK_EVENT, unlinked);
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener(UNLINK_EVENT, unlinked);
    };
  }, []);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  useEffect(() => {
    let initial = fresh,
      lost: boolean | undefined;
    try {
      const draft = session.open();
      ({ plan: initial, lost } = restore(draft));
      setSaved(!!draft);
      unreadable.current = !!lost;
      if (lost) {
        setError("Could not restore the saved draft.");
        session.unlink();
      }
      setLink(session.link);
    } catch {
      setError("Could not restore the saved draft.");
    }
    latest.current = initial;
    setPlan(initial);
    const query = new URLSearchParams(location.search);
    const opened = takeOver();
    if (opened) {
      if (lost) setError("Could not restore the saved draft, so your saved plan did not replace it.");
      else replace(opened.plan, initial, opened.link);
    } else if (query.has("example")) {
      if (lost) setError("Could not restore the saved draft, so the example did not replace it.");
      else replace(samplePlan, initial);
      history.replaceState(history.state, "", "/build");
    } else if (query.has("new")) {
      // Asks like the "New plan" button: the link alone can't tell whether the draft has unsaved changes.
      if (lost) setError("Could not restore the saved draft, so a new plan did not replace it.");
      else replace(fresh, initial);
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
          {canParse && (
            <button onClick={() => setPanel({ kind: "parse" })}>
              <ClipboardPaste /> Paste written plan
            </button>
          )}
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
      {elsewhere && (
        <div role="alert" className="error">
          <p>
            This draft was changed in another tab. Changes you make here aren&apos;t being kept in this browser.
          </p>
          <div className="actions">
            <button className="secondary" onClick={load}>
              Load it
            </button>
            <button onClick={() => change(plan, () => session.keep(plan))}>Keep this one</button>
          </div>
        </div>
      )}
      {savable && (
        <SavePlan
          plan={savable}
          link={link}
          startNew={() => take(fresh)}
          begin={beginSave}
        />
      )}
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
        {panel?.kind === "parse" && <ParsePlan accept={(next) => replace(next)} />}
        {panel?.kind === "choose" && <Picker choose={(type) => setPanel({ kind: "edit", type })} />}
        {panel?.kind === "edit" && <AssumptionEditor old={panel.old} type={panel.type} save={save} />}
        {panel?.kind === "replace" && !(link && panel.link?.id === link.id) && (
          <ReplaceDraft
            name={plan.name}
            savable={savable}
            link={link}
            begin={beginSave}
            proceed={(saved) => {
              // Cancelled, or the builder was left, while the draft was being saved.
              if (gone.current || shown.current !== panel) return true;
              if (saved && draftDiffers(writePlanFile(latest.current), saved)) return false;
              take(panel.next, panel.link);
              return true;
            }}
            cancel={() => setPanel(undefined)}
          />
        )}
        {/* The incoming copy is the older one of this very plan, so saving isn't offered. */}
        {panel?.kind === "replace" && link && panel.link?.id === link.id && (
          <>
            <h2>Replace your draft?</h2>
            <p>
              {plan.name !== panel.next.name
                ? `This will replace “${plan.name}” with “${panel.next.name}”.`
                : panel.link
                  ? `This will replace your draft of “${plan.name}” with the saved version.`
                  : `This will replace your draft of “${plan.name}” with another plan of the same name.`}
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
