"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Ref } from "react";
import { Bookmark, LogIn, LogOut, Menu, Shield, X } from "lucide-react";
import { useAccount } from "./AccountProvider";
import { Avatar } from "./Avatar";
import s from "./account.module.css";

function useUser() {
  const { account } = useAccount();
  return account?.enabled ? account.user : null;
}

export function AccountLink() {
  const user = useUser();
  const path = usePathname();
  if (!user) return null;
  return (
    <Link aria-current={path.startsWith("/plans") ? "page" : undefined} href="/plans">
      My plans
    </Link>
  );
}

export function BarSignIn() {
  const { account, openSignIn } = useAccount();
  if (!account?.enabled || account.user) return null;
  return (
    <button className="enter" aria-haspopup="dialog" onClick={() => openSignIn("bar")}>
      Sign in
    </button>
  );
}

/** Signed in, the menu button also shows who is signed in. */
export function MenuButton({ open, toggle, ref }: { open: boolean; toggle: () => void; ref: Ref<HTMLButtonElement> }) {
  const user = useUser();
  return (
    <button
      ref={ref}
      className={user ? "me" : undefined}
      aria-expanded={open}
      aria-label={open ? "Close menu" : user ? "Open menu, signed in as " + user.name : "Open menu"}
      onClick={toggle}
    >
      {user && <Avatar name={user.name} />}
      {open ? <X /> : <Menu />}
    </button>
  );
}

/** The account group at the top of the menu. Items are direct children of it, so they share its style. */
export function AccountMenu({ leave }: { leave: () => void }) {
  const { account, busy, openSignIn, signOut } = useAccount();
  if (!account?.enabled) return null;
  if (!account.user)
    return (
      <button
        aria-haspopup="dialog"
        onClick={() => {
          // Focus moves to the menu button first, so the dialog can give it back there.
          leave();
          openSignIn("bar");
        }}
      >
        <LogIn /> Sign in
      </button>
    );
  const { name } = account.user;
  return (
    <>
      <p className={s.person} title={name}>
        <Avatar name={name} />
        <span>
          <span className="visually-hidden">Signed in as </span>
          {name}
        </span>
      </p>
      <Link href="/plans">
        <Bookmark /> My plans
      </Link>
      <button disabled={busy} onClick={signOut}>
        <LogOut /> Sign out
      </button>
    </>
  );
}

export function PrivacyItem() {
  const { account } = useAccount();
  if (!account?.enabled) return null;
  return (
    <Link href="/privacy">
      <Shield /> Privacy
    </Link>
  );
}
