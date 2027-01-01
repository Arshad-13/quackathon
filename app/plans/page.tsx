"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarClock, History, LogOut, MonitorSmartphone, Plus, Trash2 } from "lucide-react";
import { MAX_PLANS, MAX_WATCHED, type PlanSummary } from "../../src/accounts/types.ts";
import { useAccount } from "../components/account/AccountProvider";
import { Confirm } from "../components/account/Confirm";
import { SignIn } from "../components/account/SignIn";
import { Avatar } from "../components/account/Avatar";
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
        <SignedOut />
      ) : (
        <Mine />
      )}
    </div>
  );
}

function SignedOut() {
  return (
    <div className={s.welcome}>
      <div className={s.intro}>
        <h1>My plans</h1>
        <p>Save a plan and FactLock keeps watching it for you.</p>
        <ul className={s.points}>
          <li>
            <MonitorSmartphone /> Open your saved plans on any device
          </li>
          <li>
            <CalendarClock /> Have them checked every day
          </li>
          <li>
            <History /> See what changed and when
          </li>
        </ul>
        <SignIn />
      </div>
      <section className={s.example} aria-labelledby="example">
        <h3 id="example">Example history</h3>
        <ol>
          <li>
            <small>Today · Daily check</small>
            <p>
              <span>$1 costs at most ₹86</span>
              <Badge status="at_risk" />
              <span className={s.arrow} aria-hidden="true">
                →
              </span>
              <span className="visually-hidden">, now </span>
              <Badge status="broken" />
            </p>
            <p>
              <span>Pune gets at most 10 mm of rain over the next 3 days</span>
              <Badge status="holds" />
            </p>
          </li>
          <li>
            <small>Yesterday · Daily check</small>
            <p>
              <span>$1 costs at most ₹86</span>
              <Badge status="at_risk" />
            </p>
            <p>
              <span>Pune gets at most 10 mm of rain over the next 3 days</span>
              <Badge status="holds" />
            </p>
          </li>
        </ol>
      </section>
    </div>
  );
}

function Mine() {
  const { account, busy, signOut, expired, deleteAccount } = useAccount();
  const name = (account?.enabled && account.user?.name) || "";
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
        {/* With nothing saved, the welcome below has this link. */}
        {!plans ? (
          <Link className="secondary" href="/build">
            Plan builder
          </Link>
        ) : (
          plans.length > 0 &&
          plans.length < MAX_PLANS && (
            <Link className="secondary" href="/build?new">
              <Plus /> New plan
            </Link>
          )
        )}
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
        <div className={s.intro}>
          <p>Nothing saved yet. Build a plan or start from the example, then choose Save plan.</p>
          <div className="actions">
            <Link className="cta" href="/build">
              Build a plan
            </Link>
            <Link className="secondary" href="/build?example">
              Start from the example
            </Link>
          </div>
        </div>
      ) : (
        <>
          <p>
            {plans.length} of {MAX_PLANS} plans saved. Up to {MAX_WATCHED} can be checked every day.
          </p>
          {plans.length >= MAX_PLANS && (
            <p>
              You&apos;ve saved {MAX_PLANS} plans, the most an account can hold. Delete one to save another.
            </p>
          )}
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
        <p className={s.who}>
          <Avatar name={name} />
          <span>Signed in as {name}</span>
        </p>
        <div className="actions">
          <button className="secondary" disabled={busy} onClick={signOut}>
            <LogOut /> Sign out
          </button>
          <button className={s.quietDanger} onClick={() => setAsk({})}>
            Delete my account and plans
          </button>
        </div>
        <p>
          <Link href="/privacy">What an account stores</Link>
        </p>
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
