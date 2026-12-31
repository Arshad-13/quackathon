import type { Metadata } from "next";
import Link from "next/link";
import { MAX_HISTORY } from "../../src/accounts/types.ts";
import s from "../components/account/account.module.css";

export const metadata: Metadata = { title: "Privacy · FactLock" };

export default function Privacy() {
  return (
    <div className={"wrap " + s.page}>
      <div className={s.text}>
        <h1>Privacy</h1>

        <h2>Checking without an account</h2>
        <p>
          You don&apos;t need an account to check a plan, and FactLock doesn&apos;t store your plan when you
          check without one. Your draft stays in this browser.
        </p>

        <h2>What an account stores</h2>
        <p>
          Your name, email address and picture from the service you sign in with, the plans you save, and their
          checks (the newest {MAX_HISTORY} for each plan). The sign-in keys that service gives us are stored
          encrypted, and a cookie keeps you signed in. FactLock never gets your password, and doesn&apos;t keep
          your IP address with your sign-in.
        </p>

        <h2>Where your assumptions go</h2>
        <p>
          To check an assumption, its details, such as a company or place name, are sent through Produck to the
          data sources. This also happens for daily checks of saved plans.
        </p>
        <p>Please don&apos;t save confidential plans.</p>

        <h2>Deleting everything</h2>
        <p>
          Open <Link href="/plans">My plans</Link> and choose “Delete my account and plans” at the bottom. Your
          account, saved plans and checks are deleted. You can also delete one plan at a time.
        </p>
      </div>
    </div>
  );
}
