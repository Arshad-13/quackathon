"use client";
import Link from "next/link";
import { PROVIDER_NAMES, useAccount } from "./AccountProvider";
import s from "./account.module.css";

export function SignInButtons({ focus }: { focus?: boolean }) {
  const { account, busy, signIn } = useAccount();
  if (!account?.enabled) return null;
  return (
    <div className={s.signin}>
      <div className="actions">
        {account.providers.map((provider, i) => (
          <button
            key={provider}
            autoFocus={focus && i === 0}
            className="secondary"
            disabled={busy}
            onClick={() => signIn(provider)}
          >
            Sign in with {PROVIDER_NAMES[provider]}
          </button>
        ))}
      </div>
      <Link className={s.quiet} href="/privacy">
        What an account stores
      </Link>
    </div>
  );
}
