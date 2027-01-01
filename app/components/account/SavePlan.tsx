"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Check, Plus, Save } from "lucide-react";
import { writePlanFile } from "../../../src/plan/file.ts";
import type { Plan } from "../../../src/types.ts";
import { useIsland } from "../Workspace";
import { useAccount } from "./AccountProvider";
import { changePlan, createPlan, problemText, statusOf } from "./api.ts";
import { unlinkDraft, type SavedLink } from "./draft.ts";
import s from "./account.module.css";

/**
 * `link` is the saved plan that this very content was opened from, if any. `begin` is called before saving,
 * and the function it returns is told where the plan ended up. `startNew` empties the builder, and is only
 * offered (by the builder) while what it holds is saved. Nothing is shown while accounts are off.
 */
export function SavePlan({
  plan,
  link,
  begin,
  startNew,
}: {
  plan: Plan;
  link?: SavedLink;
  begin: () => (saved: SavedLink) => void;
  startNew?: () => void;
}) {
  const { account, expired, openSignIn } = useAccount();
  const { notify } = useIsland();
  const [movedOn, setMovedOn] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [signedOut, setSignedOut] = useState(false),
    [done, setDone] = useState<{ id: string; text: string }>();
  const lock = useRef(false);
  const user = account?.enabled ? account.user : null;
  useEffect(() => {
    if (!user) setDone(undefined);
  }, [user]);
  if (!account?.enabled) return null;
  const text = writePlanFile(plan);
  const saved = done?.text === text ? done : undefined;
  // After a refusal because the saved plan moved on, only "Save as new" is left.
  const target = link && movedOn !== link.id + ":" + link.revision ? link : undefined;

  async function save(over?: SavedLink) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setSignedOut(false);
    try {
      const finish = begin();
      const summary = over
        ? await changePlan(over.id, { plan, revision: over.revision })
        : await createPlan(plan);
      // Storage that fails here only means the next save is a new one. The plan itself is saved.
      try {
        finish({ id: summary.id, revision: summary.revision });
      } catch {}
      setDone({ id: summary.id, text });
      notify({ text: "Plan saved" });
    } catch (e) {
      if (statusOf(e) === 401) {
        expired();
        setSignedOut(true);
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
    <div className={s.save}>
      <div className="actions">
        {!user ? (
          <button className="secondary" aria-haspopup="dialog" onClick={() => openSignIn("draft")}>
            <Save /> Sign in to save
          </button>
        ) : saved ? (
          <>
            <p className={s.done}>
              <Check /> Plan saved.{" "}
              <Link href={"/plans/" + encodeURIComponent(saved.id)}>View saved plan</Link>
            </p>
            {startNew && (
              <button className="secondary" onClick={startNew}>
                <Plus /> Start a new plan
              </button>
            )}
          </>
        ) : target ? (
          <>
            <button className="secondary" disabled={busy} onClick={() => void save(target)}>
              <Save /> Save changes
            </button>
            <button className={"secondary " + s.bare} disabled={busy} onClick={() => void save()}>
              Save as new
            </button>
          </>
        ) : (
          <button className="secondary" disabled={busy} onClick={() => void save()}>
            <Save /> {link ? "Save as new" : "Save plan"}
          </button>
        )}
        <small>
          {user && !saved && target
            ? "“Save changes” updates your saved plan. “Save as new” keeps both."
            : "A saved plan can be checked every day."}
        </small>
      </div>
      {error && (
        <div className={s.refused}>
          <p role="alert" className="error">
            {error}
          </p>
          {signedOut && !user && (
            <button className="secondary" aria-haspopup="dialog" onClick={() => openSignIn("draft")}>
              Sign in
            </button>
          )}
        </div>
      )}
    </div>
  );
}
