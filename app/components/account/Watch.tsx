"use client";
import s from "./account.module.css";

export function Watch({
  name,
  checked,
  busy,
  change,
}: {
  name: string;
  checked: boolean;
  busy: boolean;
  change: (on: boolean) => void;
}) {
  // Not `disabled` while saving: that would drop keyboard focus.
  return (
    <label className={s.watch}>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        aria-busy={busy}
        onChange={(e) => busy || change(e.target.checked)}
      />
      <span>
        Check every day<span className="visually-hidden">: {name}</span>
      </span>
    </label>
  );
}
