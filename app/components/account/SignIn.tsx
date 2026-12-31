"use client";
import Link from "next/link";
import { useEffect, useId, useLayoutEffect, useRef } from "react";
import { X } from "lucide-react";
import modal from "../builder/builder.module.css";
import { PROVIDER_NAMES, useAccount, type SignInReason } from "./AccountProvider";
import s from "./account.module.css";

const WHY: Record<SignInReason, string> = {
  bar: "Save your plans, have them checked every day and see what changed.",
  draft: "Your draft stays in this browser while you sign in. You'll come back to this page.",
};

function GitHubMark() {
  return (
    <svg className={s.brandMark} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.012 8.012 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

/** The one way to sign in, the same everywhere. */
export function SignIn() {
  const { account, busy, opening, signIn, closeSignIn } = useAccount();
  if (!account?.enabled) return null;
  return (
    <div className={s.signin}>
      {account.providers.map((provider, i) => (
        <button
          key={provider}
          data-provider
          className={i ? "secondary" : "cta"}
          disabled={busy}
          onClick={() => signIn(provider)}
        >
          {provider === "github" && <GitHubMark />}
          {opening === provider
            ? `Opening ${PROVIDER_NAMES[provider]}…`
            : `Continue with ${PROVIDER_NAMES[provider]}`}
        </button>
      ))}
      <p className={s.note}>
        New here? This creates your account too. <Link href="/privacy" onClick={closeSignIn}>
          What an account stores
        </Link>
      </p>
    </div>
  );
}

export function SignInDialog() {
  const { account, asking } = useAccount();
  return account?.enabled && !account.user && asking ? <Dialog reason={asking} /> : null;
}

function Dialog({ reason }: { reason: SignInReason }) {
  const { opening, problem, closeSignIn } = useAccount();
  const dialog = useRef<HTMLDialogElement>(null),
    pressedOutside = useRef(false),
    heading = useId(),
    why = useId();
  // A layout effect, so it closes while still on the page and focus goes back to the button that opened it.
  useLayoutEffect(() => {
    const box = dialog.current;
    box?.showModal();
    return () => box?.close();
  }, []);
  // On opening, and again if the provider couldn't be reached.
  useEffect(() => {
    if (!opening) dialog.current?.querySelector<HTMLElement>("[data-provider]")?.focus();
  }, [opening]);
  function outside(e: React.MouseEvent) {
    const box = e.currentTarget.getBoundingClientRect();
    return (
      e.target === e.currentTarget &&
      (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)
    );
  }
  return (
    <dialog
      ref={dialog}
      className={modal.modal + " " + s.entry}
      aria-labelledby={heading}
      aria-describedby={why}
      onCancel={(e) => {
        e.preventDefault();
        closeSignIn();
      }}
      // Closed by the browser itself. The check skips the close that a re-run of the effect above causes.
      onClose={() => {
        if (!dialog.current?.open) closeSignIn();
      }}
      onPointerDown={(e) => (pressedOutside.current = outside(e))}
      onClick={(e) => {
        if (pressedOutside.current && outside(e)) closeSignIn();
      }}
    >
      <button className={modal.close + " " + s.square} aria-label="Close" onClick={closeSignIn}>
        <X />
      </button>
      <img src="/pip.svg" width="72" alt="" />
      <h2 id={heading}>Sign in to FactLock</h2>
      <p id={why}>{WHY[reason]}</p>
      <SignIn />
      {problem && (
        <p role="alert" className="error">
          {problem}
        </p>
      )}
    </dialog>
  );
}
