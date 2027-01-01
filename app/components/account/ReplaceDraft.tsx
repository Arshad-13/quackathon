"use client";
import { useRef, useState } from "react";
import { writePlanFile } from "../../../src/plan/file.ts";
import type { Plan } from "../../../src/types.ts";
import { useIsland } from "../Workspace";
import { useAccount } from "./AccountProvider";
import { changePlan, createPlan, problemText, statusOf } from "./api.ts";
import { unlinkDraft, type SavedLink } from "./draft.ts";
import s from "./account.module.css";

/**
 * Asked when another plan would take over a draft that has something to lose. `savable` is the draft, if it
 * could be saved. `begin` is as for SavePlan. `proceed` continues with the plan that was asked for, and
 * answers false if the draft is no longer what was just saved.
 */
export function ReplaceDraft({
  name,
  savable,
  link,
  begin,
  proceed,
  cancel,
}: {
  name: string;
  savable?: Plan;
  link?: SavedLink;
  begin: () => (saved: SavedLink) => void;
  proceed: (saved?: Plan) => boolean;
  cancel: () => void;
}) {
  const { account, expired } = useAccount();
  const { notify } = useIsland();
  const [movedOn, setMovedOn] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const lock = useRef(false);
  const signedIn = !!(account?.enabled && account.user);
  const canSave = signedIn && !!savable;
  // After a refusal because the saved plan moved on, only saving as new is left.
  const conflict = !!link && movedOn === link.id + ":" + link.revision;

  async function save() {
    if (lock.current || !savable) return;
    lock.current = true;
    setBusy(true);
    setError("");
    const over = conflict ? undefined : link;
    try {
      const finish = begin();
      const summary = over
        ? await changePlan(over.id, { plan: savable, revision: over.revision })
        : await createPlan(savable);
      // Storage that fails here only means the next save is a new one. The plan itself is saved.
      try {
        finish({ id: summary.id, revision: summary.revision });
      } catch {}
      if (proceed(savable)) notify({ text: "Plan saved" });
      else setError("The draft changed while it was being saved. Save it again to keep the latest changes.");
    } catch (e) {
      if (statusOf(e) === 401) {
        expired();
        setError("You've been signed out. Sign in again to save.");
      } else if (over && statusOf(e) === 404) {
        unlinkDraft(over.id);
        setError("That saved plan no longer exists. You can save this as a new plan.");
      } else {
        if (over && statusOf(e) === 409) setMovedOn(over.id + ":" + over.revision);
        setError(problemText(e));
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <h2>Keep your current draft?</h2>
      <p>
        “{name || "Untitled plan"}” {link ? "has changes that aren't saved" : "isn't saved to your account"}.
        The builder holds one draft at a time.
      </p>
      {account?.enabled && !account.user && <p>Sign in to save it, or download it first.</p>}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="actions">
        {canSave && (
          <button className={"cta " + s.tap} disabled={busy} onClick={() => void save()}>
            {conflict ? "Save as new and continue" : "Save and continue"}
          </button>
        )}
        <button className={(canSave ? "secondary " : "cta ") + s.tap} onClick={() => proceed()}>
          Continue without saving
        </button>
        <button className={s.tap} onClick={cancel}>
          Cancel
        </button>
      </div>
    </>
  );
}
