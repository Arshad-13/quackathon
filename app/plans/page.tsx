"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { MAX_WATCHED, type PlanSummary } from "../../src/accounts/types.ts";
import { useAccount } from "../components/account/AccountProvider";
import { Confirm } from "../components/account/Confirm";
import { SignInButtons } from "../components/account/SignIn";
import { Watch } from "../components/account/Watch";
import { changePlan, deletePlan, listPlans, problemText, statusOf } from "../components/account/api.ts";
import { unlinkDraft } from "../components/account/draft.ts";
import { Badge, statuses } from "../components/checks";
import { dateText } from "../components/results/Evidence";
import s from "../components/account/account.module.css";

export default function Plans() {
  const { account } = useAccount();
  return (
    <div className={"wrap " + s.page}>
      {!account ? (
        <p role="status">Loading…</p>
      ) : !account.enabled ? (
        <>
          <h1>My plans</h1>
          <p>
            Accounts aren&apos;t available. You can still <Link href="/build">build and check a plan</Link>.
          </p>
        </>
      ) : !account.user ? (
        <section>
          <h1>My plans</h1>
          <p>Sign in to save plans, have them checked every day and see what changed.</p>
          <SignInButtons />
        </section>
      ) : (
        <Mine />
      )}
    </div>
  );
}

function Mine() {
  const { expired, deleteAccount } = useAccount();
  const [plans, setPlans] = useState<PlanSummary[]>(),
    [error, setError] = useState(""),
    [problems, setProblems] = useState<Record<string, string>>({}),
    [pending, setPending] = useState<string[]>([]),
    [ask, setAsk] = useState<{ plan?: PlanSummary }>(),
    [deleting, setDeleting] = useState(false),
    [askError, setAskError] = useState(""),
    [status, setStatus] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const load = useCallback(async () => {
    setError("");
    try {
      setPlans(await listPlans());
    } catch (e) {
      if (statusOf(e) === 401) expired();
      else setError(problemText(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function watch(id: string, watched: boolean) {
    setPending((p) => [...p, id]);
    setProblems((p) => ({ ...p, [id]: "" }));
    try {
      const summary = await changePlan(id, { watched });
      setPlans((list) => list?.map((plan) => (plan.id === id ? summary : plan)));
    } catch (e) {
      if (statusOf(e) === 401) expired();
      else setProblems((p) => ({ ...p, [id]: problemText(e) }));
    } finally {
      setPending((p) => p.filter((other) => other !== id));
    }
  }
  function close() {
    setAsk(undefined);
    setAskError("");
  }
  async function remove() {
    if (!ask) return;
    setDeleting(true);
    setAskError("");
    const { plan } = ask;
    if (!plan) {
      const problem = await deleteAccount();
      // A full load, so nothing from the old account stays on screen.
      if (!problem) return location.assign("/");
      setAskError(problem);
      setDeleting(false);
      return;
    }
    try {
      try {
        await deletePlan(plan.id);
      } catch (e) {
        // Already gone counts as deleted.
        if (statusOf(e) !== 404) throw e;
      }
      unlinkDraft(plan.id);
      setPlans((list) => list?.filter((other) => other.id !== plan.id));
      setStatus("Deleted " + plan.name);
      close();
      // The button that had focus is gone with the plan.
      requestAnimationFrame(() => heading.current?.focus());
    } catch (e) {
      if (statusOf(e) === 401) expired();
      else setAskError(problemText(e));
    } finally {
      setDeleting(false);
    }
  }
  return (
    <>
      <div className="row">
        <h1 ref={heading} tabIndex={-1}>
          My plans
        </h1>
        <Link className="secondary" href="/build">
          Plan builder
        </Link>
      </div>
      <p className="visually-hidden" role="status">
        {status}
      </p>
      {error ? (
        <div role="alert">
          <p className="error">{error}</p>
          <button className="secondary" onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : !plans ? (
        <p role="status">Loading your plans…</p>
      ) : !plans.length ? (
        <p>
          No saved plans yet. <Link href="/build">Build a plan</Link> and choose Save plan.
        </p>
      ) : (
        <>
          <p>Up to {MAX_WATCHED} plans can be checked every day.</p>
          <ul className={s.list}>
            {plans.map((plan) => (
              <li key={plan.id}>
                <h2>
                  <Link href={"/plans/" + encodeURIComponent(plan.id)}>{plan.name}</Link>
                </h2>
                {plan.missed ? (
                  <p className="error">The daily check on {dateText(plan.missed)} didn&apos;t finish.</p>
                ) : plan.latest ? (
                  <>
                    <p>Last checked {dateText(plan.latest.checkedAt)}</p>
                    <p className={s.counts}>
                      {statuses.map((status) => (
                        <span key={status}>
                          {plan.latest!.counts[status]} <Badge status={status} />
                        </span>
                      ))}
                    </p>
                    <p>
                      {plan.latest.affected} plan {plan.latest.affected === 1 ? "part" : "parts"} affected
                    </p>
                  </>
                ) : (
                  <p>No current check. It hasn&apos;t been checked, or it was edited since.</p>
                )}
                <div className="row">
                  <Watch
                    name={plan.name}
                    checked={plan.watched}
                    busy={pending.includes(plan.id)}
                    change={(on) => void watch(plan.id, on)}
                  />
                  <button aria-label={"Delete " + plan.name} onClick={() => setAsk({ plan })}>
                    <Trash2 /> Delete
                  </button>
                </div>
                {problems[plan.id] && (
                  <p role="alert" className="error">
                    {problems[plan.id]}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      <section className={s.foot}>
        <h2>Account</h2>
        <p>
          <Link href="/privacy">What an account stores</Link>
        </p>
        <button className={"secondary " + s.danger} onClick={() => setAsk({})}>
          Delete my account and plans
        </button>
      </section>
      {ask && (
        <Confirm
          title={ask.plan ? "Delete this plan?" : "Delete your account?"}
          action={ask.plan ? "Delete plan" : "Delete account and plans"}
          busy={deleting}
          error={askError}
          confirm={() => void remove()}
          cancel={close}
        >
          {ask.plan
            ? `“${ask.plan.name}” and its history will be deleted. This can't be undone.`
            : "Your account, every saved plan and all their checks will be deleted. This can't be undone."}
        </Confirm>
      )}
    </>
  );
}
