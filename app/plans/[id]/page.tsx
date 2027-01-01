"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Pencil, RefreshCw, Trash2 } from "lucide-react";
import type { PlanDetail } from "../../../src/accounts/types.ts";
import { useAccount } from "../../components/account/AccountProvider";
import { Confirm } from "../../components/account/Confirm";
import { SignIn } from "../../components/account/SignIn";
import { Watch } from "../../components/account/Watch";
import { DiscordSettingsPanel } from "../../components/account/DiscordSettingsPanel";
import {
  changePlan,
  checkPlan,
  deletePlan,
  getPlan,
  problemText,
  statusOf,
} from "../../components/account/api.ts";
import { historyLines, type Line } from "../../components/account/history.ts";
import { handOver, unlinkDraft } from "../../components/account/draft.ts";
import { planView } from "../../components/account/view.ts";
import { Report } from "../../components/results/Report";
import { dateText } from "../../components/results/Evidence";
import { STATUS_WORDS } from "../../status-label";
import s from "../../components/account/account.module.css";

export default function SavedPlanPage() {
  const { account } = useAccount();
  const { id } = useParams<{ id: string }>();
  return (
    <div className="wrap">
      <div className={s.page}>
        <div>
          <Link href="/plans">
            <ArrowLeft /> My plans
          </Link>
        </div>
        {!account ? (
          <p role="status">Loading…</p>
        ) : !account.enabled ? (
          <p>Accounts aren&apos;t available.</p>
        ) : !account.user ? (
          <section className={s.intro}>
            <h1>Saved plan</h1>
            <p>Sign in to see this plan.</p>
            <SignIn />
          </section>
        ) : (
          <Detail key={id} id={id} />
        )}
      </div>
    </div>
  );
}

function Detail({ id }: { id: string }) {
  const { expired } = useAccount();
  const router = useRouter();
  const [detail, setDetail] = useState<PlanDetail>(),
    [gone, setGone] = useState(false),
    [error, setError] = useState(""),
    [checking, setChecking] = useState(false),
    [watching, setWatching] = useState(false),
    [asking, setAsking] = useState(false),
    [deleting, setDeleting] = useState(false),
    [askError, setAskError] = useState(""),
    [unconfirmed, setUnconfirmed] = useState<string>();
  const lock = useRef(false);

  function fail(e: unknown, show = setError) {
    if (statusOf(e) === 401) expired();
    else if (statusOf(e) === 404) {
      unlinkDraft(id);
      setGone(true);
    } else show(problemText(e));
  }
  const load = useCallback(async () => {
    try {
      setDetail(await getPlan(id));
    } catch (e) {
      fail(e);
    }
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);

  async function check() {
    if (lock.current) return;
    lock.current = true;
    setChecking(true);
    setError("");
    setUnconfirmed(undefined);
    const before = detail?.history[0]?.id ?? "";
    window.dispatchEvent(new Event("scan"));
    try {
      const entry = await checkPlan(id);
      if (entry.error === undefined) window.dispatchEvent(new Event("verified"));
      setDetail((old) => old && { ...old, history: [entry, ...old.history] });
      // The plan's own "latest" comes from the server.
      await load();
    } catch (e) {
      fail(e);
      // The shown report can't be called current. Reload, in case the server did finish.
      if (statusOf(e) !== 401 && statusOf(e) !== 404) {
        setUnconfirmed(before);
        await load();
      }
    } finally {
      lock.current = false;
      setChecking(false);
    }
  }
  async function watch(watched: boolean) {
    setWatching(true);
    setError("");
    try {
      const summary = await changePlan(id, { watched });
      // Changed elsewhere: the new revision must not be paired with the old content.
      if (summary.revision !== detail?.plan.revision) await load();
      else setDetail((old) => old && { ...old, plan: { ...summary, plan: old.plan.plan } });
    } catch (e) {
      fail(e);
    } finally {
      setWatching(false);
    }
  }
  async function remove() {
    setDeleting(true);
    setAskError("");
    try {
      await deletePlan(id);
    } catch (e) {
      if (statusOf(e) !== 404) {
        setDeleting(false);
        return fail(e, setAskError);
      }
    }
    unlinkDraft(id);
    router.push("/plans");
  }

  if (gone)
    return (
      <div role="alert">
        <h1>Plan not found</h1>
        <p>It may have been deleted.</p>
      </div>
    );
  if (!detail)
    return error ? (
      <div role="alert">
        <p className="error">{error}</p>
        <button
          className="secondary"
          onClick={() => {
            setError("");
            void load();
          }}
        >
          Try again
        </button>
      </div>
    ) : (
      <p role="status">Loading your plan…</p>
    );

  const { plan, history } = detail;
  const { shown, report, previous, newest, failed, missed, interrupted, edited, stale } = planView(
    detail,
    unconfirmed,
  );
  function edit() {
    try {
      handOver({ id, revision: plan.revision }, plan.plan);
      router.push("/build");
    } catch {
      setError("Enable browser storage to edit this plan.");
    }
  }
  return (
    <>
      <div>
        {(!report || report.plan.name !== plan.name) && <h1 className={report ? undefined : s.unchecked}>{plan.name}</h1>}
        <div className="actions">
          <button className="secondary" aria-disabled={checking} onClick={() => void check()}>
            <RefreshCw /> {checking ? "Checking…" : "Check now"}
          </button>
          <button onClick={edit}>
            <Pencil /> Edit
          </button>
          <button onClick={() => setAsking(true)}>
            <Trash2 /> Delete
          </button>
          <Watch name={plan.name} checked={plan.watched} busy={watching} change={(on) => void watch(on)} />
        </div>
        <p className="visually-hidden" role="status">
          {checking ? "Checking your assumptions…" : ""}
        </p>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </div>
      <DiscordSettingsPanel key={plan.id} id={plan.id} watched={plan.watched} />
      {interrupted && (
        <div role="alert">
          <p className="error">
            That check didn&apos;t finish.
            {report && ` The report below is older, from ${dateText(report.checkedAt)}.`}
          </p>
        </div>
      )}
      {missed && (
        <p role="status" className="error">
          The daily check on {dateText(missed)} didn&apos;t finish.
          {report && stale && ` The report below is older, from ${dateText(report.checkedAt)}.`}
        </p>
      )}
      {failed !== undefined && (
        <div role="alert">
          <p className="error">
            The latest check, {dateText(newest.checkedAt)}, failed: {failed}
          </p>
          {report && <p>The report below is older, from {dateText(report.checkedAt)}.</p>}
        </div>
      )}
      {edited && (
        <p role="status" className="error">
          {edited === "again"
            ? "You edited this plan since this check. Choose Check now to check it again."
            : "You edited this plan after this check. The results below are for an earlier version. Choose Check now to check the plan as it is."}
        </p>
      )}
      {report ? (
        <div>
          <Report key={shown.id} report={report} previous={previous} stale={stale} />
        </div>
      ) : (
        <p>No results yet. Choose Check now.</p>
      )}
      {history.length > 0 && (
        <section>
          <h2>History</h2>
          <ol className={s.list}>
            {historyLines(history).map((line) => (
              <Past key={line.entry.id} line={line} />
            ))}
          </ol>
        </section>
      )}
      {asking && (
        <Confirm
          title="Delete this plan?"
          action="Delete plan"
          busy={deleting}
          error={askError}
          confirm={() => void remove()}
          cancel={() => {
            setAsking(false);
            setAskError("");
          }}
        >
          “{plan.name}” and its history will be deleted. This can&apos;t be undone.
        </Confirm>
      )}
    </>
  );
}

function Past({ line }: { line: Line }) {
  const { entry } = line;
  return (
    <li>
      <h3>
        {dateText(entry.checkedAt)} · {entry.trigger === "daily" ? "Daily check" : "Manual check"}
      </h3>
      {line.kind === "failed" ? (
        <p className="error">Check failed: {entry.error}</p>
      ) : line.kind === "first" ? (
        <p>First successful check kept in this history.</p>
      ) : (
        <>
          {line.changes.length ? (
            <ul>
              {line.changes.map((change) => (
                <li key={change.id}>
                  {change.statement}: {STATUS_WORDS[change.from]} → {STATUS_WORDS[change.to]}
                </li>
              ))}
            </ul>
          ) : (
            <p>{line.compared ? "No changes." : "Nothing to compare."}</p>
          )}
          {line.removed > 0 && (
            <p>
              {line.removed} {line.removed === 1 ? "assumption" : "assumptions"} removed.
            </p>
          )}
          {line.skipped > 0 && (
            <p>
              {line.skipped} new or edited {line.skipped === 1 ? "assumption wasn't" : "assumptions weren't"}{" "}
              compared.
            </p>
          )}
        </>
      )}
    </li>
  );
}
