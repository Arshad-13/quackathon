"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Save } from "lucide-react";
import { writePlanFile } from "../../../src/plan/file.ts";
import type { Plan } from "../../../src/types.ts";
import { useIsland } from "../Workspace";
import { useAccount } from "./AccountProvider";
import { SignInButtons } from "./SignIn";
import { changePlan, createPlan, problemText, statusOf } from "./api.ts";
import { LINK_EVENT, clearLink, linkVersion, readLink, writeLink } from "./link.ts";
import s from "./account.module.css";

/**
 * `linked` says this plan is the builder's draft, so it may be saved over the plan it was opened from.
 * Nothing is shown while accounts are off.
 */
export function SavePlan({ plan, linked }: { plan: Plan; linked: boolean }) {
  const { account, expired } = useAccount();
  const { notify } = useIsland();
  const [link, setLink] = useState<string>(),
    [offer, setOffer] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState<{ id: string; text: string }>();
  const lock = useRef(false);
  const user = account?.enabled ? account.user : null;
  useEffect(() => {
    const read = () => setLink(readLink());
    read();
    window.addEventListener(LINK_EVENT, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(LINK_EVENT, read);
      window.removeEventListener("storage", read);
    };
  }, []);
  useEffect(() => {
    if (!user) setDone(undefined);
  }, [user]);
  if (!account?.enabled) return null;
  const text = writePlanFile(plan);
  const saved = done?.text === text ? done : undefined;
  const target = linked ? link : undefined;

  async function save(id?: string) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    const version = linkVersion();
    try {
      const summary = id ? await changePlan(id, { plan }) : await createPlan(plan);
      if (linked && version === linkVersion()) writeLink(summary.id);
      setDone({ id: summary.id, text });
      notify({ text: "Plan saved" });
    } catch (e) {
      if (statusOf(e) === 401) {
        expired();
        setOffer(true);
        setError("You've been signed out. Sign in again to save.");
      } else if (id && statusOf(e) === 404) {
        clearLink(id);
        setError("That saved plan no longer exists. You can save this as a new plan.");
      } else setError(problemText(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <div className={s.save}>
      <div className="actions">
        {!user ? (
          <button className="secondary" aria-expanded={offer} onClick={() => setOffer(!offer)}>
            <Save /> Sign in to save
          </button>
        ) : saved ? (
          <p>
            Plan saved. <Link href={"/plans/" + encodeURIComponent(saved.id)}>View saved plan</Link>
          </p>
        ) : target ? (
          <>
            <button className="secondary" disabled={busy} onClick={() => void save(target)}>
              <Save /> Save changes
            </button>
            <button disabled={busy} onClick={() => void save()}>
              Save as new
            </button>
          </>
        ) : (
          <button className="secondary" disabled={busy} onClick={() => void save()}>
            <Save /> Save plan
          </button>
        )}
        <small>A saved plan can be checked every day.</small>
      </div>
      {!user && offer && <SignInButtons focus />}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  );
}
