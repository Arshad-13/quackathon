"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { loadPlan } from "../../src/plan/store.ts";
import type { PlanReport } from "../../src/types.ts";
import { useIsland } from "../components/Workspace";
import { Report } from "../components/results/Report";
import s from "../components/results/report.module.css";

export default function Results() {
  const { setActivity } = useIsland();
  const [report, setReport] = useState<PlanReport>(),
    [previous, setPrevious] = useState<PlanReport>();
  const [busy, setBusy] = useState(true),
    [error, setError] = useState("");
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
      const response = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(plan),
        signal: AbortSignal.any([current.signal, AbortSignal.timeout(65000)]),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to check this plan.");
      if (!current.signal.aborted) {
        setReport(data);
        window.dispatchEvent(new Event("verified"));
      }
    } catch (e) {
      if (!current.signal.aborted) setError(e instanceof Error ? e.message : "Check failed. Try again.");
    } finally {
      if (!current.signal.aborted) setBusy(false);
    }
  }, []);
  useEffect(() => {
    const timer = setTimeout(check, 0);
    return () => {
      clearTimeout(timer);
      request.current?.abort();
    };
  }, [check]);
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
        <button
          disabled={busy}
          onClick={() => {
            setPrevious(report);
            void check();
          }}
        >
          <RefreshCw /> Check again
        </button>
      </div>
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
              {report && <p>Showing the previous report.</p>}
              <Link className="secondary" href="/build">
                Open builder
              </Link>
            </div>
          )}
          {report && <Report report={report} previous={previous} />}
        </>
      )}
    </div>
  );
}
