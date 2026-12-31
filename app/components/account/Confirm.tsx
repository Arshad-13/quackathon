"use client";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import modal from "../builder/builder.module.css";
import s from "./account.module.css";

/** Ask before deleting. The dialog keeps focus inside and gives it back when it closes. */
export function Confirm({
  title,
  action,
  busy,
  error,
  confirm,
  cancel,
  children,
}: {
  title: string;
  action: string;
  busy: boolean;
  error?: string;
  confirm: () => void;
  cancel: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    safe = useRef<HTMLButtonElement>(null),
    heading = useId();
  // A layout effect, so it closes while still on the page and focus goes back to the button that opened it.
  useLayoutEffect(() => {
    const box = dialog.current;
    box?.showModal();
    safe.current?.focus();
    return () => box?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={modal.modal}
      aria-labelledby={heading}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) cancel();
      }}
    >
      <h2 id={heading}>{title}</h2>
      <p>{children}</p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="actions">
        <button className={"secondary " + s.danger} aria-disabled={busy} onClick={() => busy || confirm()}>
          {busy ? "Deleting…" : action}
        </button>
        <button ref={safe} className={s.tap} aria-disabled={busy} onClick={() => busy || cancel()}>
          Cancel
        </button>
      </div>
    </dialog>
  );
}
