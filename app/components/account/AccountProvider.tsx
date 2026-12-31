"use client";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createAuthClient } from "better-auth/react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import type { Account, Provider } from "../../../src/accounts/types.ts";
import { getAccount } from "./api.ts";
import { unlinkDraft } from "./draft.ts";
import s from "./account.module.css";

export const PROVIDER_NAMES: Record<Provider, string> = { github: "GitHub", google: "Google" };
const SIGN_IN_FAILED = "Sign-in didn't work. Try again.";

export type SignInReason = "bar" | "draft";

type Controls = {
  /** Undefined until /api/account has answered. A failure counts as accounts off. */
  account?: Account;
  busy: boolean;
  /** The provider the browser is leaving for. */
  opening?: Provider;
  /** Why sign-in or sign-out last failed. */
  problem: string;
  /** Set while the sign-in dialog is open, and says where it was opened from. */
  asking?: SignInReason;
  openSignIn: (reason: SignInReason) => void;
  closeSignIn: () => void;
  signIn: (provider: Provider) => void;
  signOut: () => void;
  /** The server says the session has ended. */
  expired: () => void;
  /** Resolves to a message when the account could not be deleted. */
  deleteAccount: () => Promise<string | undefined>;
};
const Context = createContext<Controls | null>(null);
export const useAccount = () => useContext(Context)!;

// Asked once for each page load.
let asked: Promise<Account> | undefined;
const ask = () => (asked ??= getAccount().catch((): Account => ({ enabled: false })));

let client: ReturnType<typeof createAuthClient> | undefined;
const auth = () => (client ??= createAuthClient());

export function AccountProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account>(),
    [busy, setBusy] = useState(false),
    [problem, setProblem] = useState(""),
    [opening, setOpening] = useState<Provider>(),
    [asking, setAsking] = useState<SignInReason>();
  const lock = useRef(false);
  const path = usePathname();
  function hold(value: boolean) {
    lock.current = value;
    setBusy(value);
    if (!value) setOpening(undefined);
  }
  useEffect(() => setAsking(undefined), [path]);
  function openSignIn(reason: SignInReason) {
    setProblem("");
    setAsking(reason);
  }
  function closeSignIn() {
    setProblem("");
    setAsking(undefined);
  }
  useEffect(() => {
    let gone = false;
    void ask().then((found) => {
      if (gone) return;
      setAccount(found);
      // The provider sends people back with ?error= when sign-in fails.
      const url = new URL(location.href);
      const code = url.searchParams.get("error");
      if (!found.enabled || !code) return;
      setProblem(code === "access_denied" ? "Sign-in was cancelled." : SIGN_IN_FAILED);
      url.searchParams.delete("error");
      url.searchParams.delete("error_description");
      history.replaceState(history.state, "", url.pathname + url.search + url.hash);
    });
    // Coming back with the browser's Back button must not leave the buttons disabled.
    const back = () => hold(false);
    window.addEventListener("pageshow", back);
    return () => {
      gone = true;
      window.removeEventListener("pageshow", back);
    };
  }, []);
  function expired() {
    setAccount((a) => (a?.enabled ? { ...a, user: null } : a));
  }
  async function signIn(provider: Provider) {
    if (lock.current) return;
    hold(true);
    setOpening(provider);
    setProblem("");
    try {
      const back = location.pathname;
      const { error } = await auth().signIn.social({ provider, callbackURL: back, errorCallbackURL: back });
      if (!error) return; // The browser is leaving for the provider.
    } catch {}
    setProblem(SIGN_IN_FAILED);
    hold(false);
  }
  async function signOut() {
    if (lock.current) return;
    hold(true);
    setProblem("");
    try {
      const { error } = await auth().signOut();
      if (error) setProblem("Couldn't sign out. Try again.");
      else {
        unlinkDraft();
        expired();
      }
    } catch {
      setProblem("Couldn't sign out. Check your connection and try again.");
    }
    hold(false);
  }
  async function deleteAccount() {
    try {
      const { error } = await auth().deleteUser();
      if (!error) {
        unlinkDraft();
        return;
      }
      return error.code === "SESSION_EXPIRED" || error.code === "SESSION_NOT_FRESH"
        ? "For safety, this needs a recent sign-in. Sign out, sign in again, then delete your account."
        : "Couldn't delete your account. Nothing was removed. Try again in a moment.";
    } catch {
      return "Couldn't reach FactLock. Check your connection and try again.";
    }
  }
  return (
    <Context.Provider
      value={{
        account,
        busy,
        opening,
        problem,
        asking,
        openSignIn,
        closeSignIn,
        signIn,
        signOut,
        expired,
        deleteAccount,
      }}
    >
      {children}
      {/* The open dialog shows the problem itself: this would be behind it. */}
      {problem && !asking && (
        <div className={s.banner} role="alert">
          <span>{problem}</span>
          <button aria-label="Dismiss message" onClick={() => setProblem("")}>
            <X />
          </button>
        </div>
      )}
    </Context.Provider>
  );
}
