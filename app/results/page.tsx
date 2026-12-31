"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { loadPlan } from "../../src/plan/store.ts";
import type { PlanReport } from "../../src/types.ts";
import { useIsland } from "../components/Workspace";
import { Report } from "../components/results/Report";
import { SavePlan } from "../components/account/SavePlan";
import { UNLINK_EVENT, beginRelink, linkFor, type SavedLink } from "../components/account/draft.ts";
import { dateText } from "../components/results/Evidence";
import {
  DRAFT_KEY,
  REPORT_KEY,
  draftDiffers,
  failureText,
  forgetReport,
  requestReport,
  reusableReport,
  storedReport,
} from "../components/results/check.ts";
import s from "../components/results/report.module.css";

export default function Results() {
  const { setActivity } = useIsland();
  const [{ report, previous }, setReports] = useState<{ report?: PlanReport; previous?: PlanReport }>({});
  const [busy, setBusy] = useState(true),
    [error, setError] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  // The saved plan that the shown report's plan came from, read once for each report.
  const [from, setFrom] = useState<SavedLink>();
  const request = useRef<AbortController | null>(null);
  const check = useCallback(async () => {
    request.current?.abort();
    const current = new AbortController();
    request.current = current;
    setBusy(true);
    setError("");
    try {
      const plan = loadPlan();
      if (!plan) {
        setError("Build a plan and choose Check plan to see its results.");
        return;
      }
      window.dispatchEvent(new Event("scan"));
      const signal = AbortSignal.any([current.signal, AbortSignal.timeout(65000)]);
      const data = await requestReport(plan, signal);
      if (!current.signal.aborted) {
        setReports((old) => ({ report: data, previous: old.report }));
        try {
          forgetReport();
          sessionStorage.setItem(REPORT_KEY, storedReport(plan, data));
        } catch {}
        window.dispatchEvent(new Event("verified"));
      }
    } catch (e) {
      if (!current.signal.aborted) {
        // Reopening the page must check again, not show the old report as if nothing had failed.
        forgetReport();
        setError(failureText(e));
      }
    } finally {
      if (!current.signal.aborted) setBusy(false);
    }
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => {
      let stored: PlanReport | undefined;
      try {
        const plan = loadPlan();
        if (plan) stored = reusableReport(sessionStorage.getItem(REPORT_KEY), plan, Date.now());
      } catch {}
      if (!stored) return void check();
      setReports({ report: stored });
      setBusy(false);
    }, 0);
    return () => {
      clearTimeout(timer);
      request.current?.abort();
    };
  }, [check]);
  useEffect(() => {
    function read() {
      try {
        setDraft(localStorage.getItem(DRAFT_KEY));
      } catch {}
    }
    function unlinked() {
      setFrom(undefined);
      read();
    }
    read();
    window.addEventListener("storage", read);
    window.addEventListener(UNLINK_EVENT, unlinked);
    return () => {
      window.removeEventListener("storage", read);
      window.removeEventListener(UNLINK_EVENT, unlinked);
    };
  }, []);
  useEffect(() => {
    try {
      setFrom(report && linkFor(localStorage.getItem(DRAFT_KEY), report.plan));
    } catch {
      setFrom(undefined);
    }
  }, [report]);
  useEffect(() => {
    if (busy) setActivity(<span className={s.busy}>Checking…</span>);
    return () => setActivity(null);
  }, [busy, setActivity]);
  return (
    <div className="wrap">
      <div className="row">
        <Link href="/build">
          <ArrowLeft /> Edit plan
        </Link>
        <button disabled={busy} onClick={() => void check()}>
          <RefreshCw /> Check again
        </button>
      </div>
      {!busy && report && (
        <SavePlan
          plan={report.plan}
          // Not offered once the draft has moved on: that would save an older version over it.
          link={from && linkFor(draft, report.plan)?.id === from.id ? from : undefined}
          begin={() => {
            const relink = beginRelink(report.plan, localStorage);
            return (to) => {
              relink(to);
              setFrom(to);
              setDraft(localStorage.getItem(DRAFT_KEY));
            };
          }}
        />
      )}
      {busy ? (
        <section className={s.blank} role="status">
          <img src="/pip.svg" width="165" alt="Pip the brass inspector" />
          <h2>Checking your assumptions…</h2>
        </section>
      ) : (
        <>
          {error && (
            <div role="alert" className={s.blank}>
              <img src="/pip.svg" width="110" alt="Pip the brass inspector" />
              <h2>{error}</h2>
              {report && <p>Showing the report from {dateText(report.checkedAt)}.</p>}
              <Link className="secondary" href="/build">
                Open builder
              </Link>
            </div>
          )}
          {report && (
            <Report
              report={report}
              previous={previous}
              stale={!!error}
              edited={draftDiffers(draft, report.plan)}
            />
          )}
        </>
      )}
    </div>
  );
}
