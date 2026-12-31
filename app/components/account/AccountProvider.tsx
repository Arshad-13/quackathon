"use client";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createAuthClient } from "better-auth/react";
import { X } from "lucide-react";
import type { Account, Provider } from "../../../src/accounts/types.ts";
import { getAccount } from "./api.ts";
import { unlinkDraft } from "./draft.ts";
import s from "./account.module.css";

export const PROVIDER_NAMES: Record<Provider, string> = { github: "GitHub", google: "Google" };
const SIGN_IN_FAILED = "Sign-in didn't work. Try again.";

type Controls = {
  /** Undefined until /api/account has answered. A failure counts as accounts off. */
  account?: Account;
  busy: boolean;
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
    [problem, setProblem] = useState("");
  const lock = useRef(false);
  function hold(value: boolean) {
    lock.current = value;
    setBusy(value);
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
    <Context.Provider value={{ account, busy, signIn, signOut, expired, deleteAccount }}>
      {children}
      {problem && (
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
