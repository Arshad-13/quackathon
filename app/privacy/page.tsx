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
          Your plan is sent to our server to be checked. The result may be kept in memory for up to two
          minutes, to answer the same plan faster. The plan is not saved. Your draft also stays in this browser.
        </p>

        <h2>What an account stores</h2>
        <p>
          Your name, email address and picture from the service you sign in with, your account number there,
          what access was granted, dates and your sign-in sessions. Also the plans you save, which of them are
          checked daily, and their checks (the newest {MAX_HISTORY} for each plan).
        </p>
        <p>
          If you add a Discord or Slack webhook to a plan, we store its address encrypted. When a daily check finds a
          change, the plan&apos;s name, what changed and the affected parts are sent to that channel.
          Removing the webhook, the plan or your account deletes the address.
        </p>
        <p>
          The sign-in keys that service gives us are stored encrypted, and a cookie keeps you signed in.
          FactLock never gets your password, and doesn&apos;t keep your IP address with your sign-in.
        </p>

        <h2>Where your assumptions go</h2>
        <p>
          To check an assumption, its details, such as a company or place name, are sent through Produck to the
          data sources.
        </p>
        <p>
          If you choose “Paste written plan”, the text you paste is sent to an AI service, which suggests the
          checks. FactLock doesn&apos;t save that text, but the AI service has its own rules about keeping it.
        </p>
        <p>Daily checks happen only for plans with “Check every day” on.</p>
        <p>Please don&apos;t save confidential plans.</p>

        <h2>Deleting everything</h2>
        <p>
          Open <Link href="/plans">My plans</Link> and choose “Delete my account and plans” at the bottom. This
          removes your account, plans, checks and sign-ins from our database. The database provider may keep
          backups for a short time.
        </p>
        <p>
          If you signed in more than a day ago, you&apos;ll be asked to sign in again first. You can also delete
          one plan at a time.
        </p>
      </div>
    </div>
  );
}
