"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PROVIDER_NAMES, useAccount } from "./AccountProvider";
import s from "./account.module.css";

export function AccountLink() {
  const { account } = useAccount();
  const path = usePathname();
  if (!account?.enabled || !account.user) return null;
  return (
    <Link aria-current={path.startsWith("/plans") ? "page" : undefined} href="/plans">
      My plans
    </Link>
  );
}

/** Items are direct children of the menu, so they share its style. */
export function AccountMenu() {
  const { account, busy, signIn, signOut } = useAccount();
  if (!account?.enabled) return null;
  return (
    <>
      {account.user ? (
        <>
          <Link href="/plans">My plans</Link>
          <span className={s.who}>Signed in as {account.user.name}</span>
          <button disabled={busy} onClick={signOut}>
            Sign out
          </button>
        </>
      ) : (
        account.providers.map((provider) => (
          <button key={provider} disabled={busy} onClick={() => signIn(provider)}>
            Sign in with {PROVIDER_NAMES[provider]}
          </button>
        ))
      )}
      <Link href="/privacy">Privacy</Link>
    </>
  );
}
