# Accounts: sign in, saved plans and daily checks

Checking a plan never needs an account. Signing in adds saved plans, a daily re-check and a history.

## Rules

1. **Off by default.** Without `DATABASE_URL`, `BETTER_AUTH_SECRET` and at least one provider's id and secret,
   accounts are off: `/api/account` says `{ "enabled": false }`, the other account addresses answer 503, and the
   site looks and works exactly as before. Nothing may fail at build time or import time.
2. **Your plans are yours.** Every query on plans or checks filters by the signed-in user. Someone else's plan
   answers 404, the same as one that doesn't exist.
3. **No wrong "Holds".** A failed check is stored as an error, never as a result. A plan that was edited after its
   last check must not show that check as current: an edit removes `latest` until the next check.
4. **Never trust the browser's report.** Only the server writes checks, from its own run.
5. **Same protection as `/api/check`.** Changing requests must come from our own site (`requestPolicy`), bodies are
   JSON of at most 32 KiB, and a manual check goes through the same visitor limits. It always runs anew, so that an
   older cached answer can't pass for a newer one. The limits are counted by each server copy on its own, and on
   Vercel a saved plan's check may be counted apart from `/api/check`.
6. **Little personal data.** Name, email and picture from the provider, no passwords, no IP addresses in sessions,
   and provider tokens are encrypted. Deleting an account deletes its plans and checks.
7. **No secrets in answers or logs.** Never log a caught database, provider or Produck error object.

## Parts

| Part | Files |
|---|---|
| Contract | `src/accounts/types.ts` |
| Database, store and sign-in | `src/accounts/*.ts` except `types.ts` |
| Addresses | `app/api/auth/`, `app/api/account/`, `app/api/plans/`, `app/api/cron/` |
| Tables | `db/schema.sql` for ours, Better Auth's own migration for its four |
| Pages | `app/plans/`, `app/privacy/`, `app/components/account/` |

## Daily check

Vercel calls `/api/cron/daily` once a day with `CRON_SECRET`. It checks watched plans, the longest-waiting first, two
at a time, and starts no new plan after 200 seconds. Running it twice on one day checks nothing twice.

## Settings on Vercel

| Name | Where it comes from |
|---|---|
| `DATABASE_URL` | Added by the Neon integration |
| `BETTER_AUTH_SECRET` | A long random text |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | A GitHub OAuth app, with the callback `/api/auth/callback/github` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional |
| `CRON_SECRET` | A long random text |

## Discord and Slack alerts

Each saved plan can send alerts to one Discord or Slack channel. The names of the settings and columns say Discord because it came first. They hold either kind.

For personal alerts, set `FACTLOCK_DISCORD_ENCRYPTION_KEY` to a dedicated 32-byte random
key encoded as 64 hexadecimal characters. Generate one with
`node -p "require('node:crypto').randomBytes(32).toString('hex')"`. Keep it stable and server-side.
Losing or changing this key requires owners to save their webhook URLs again.

Apply the existing account migration against the intended database before using the settings.
The migration adds `discord_enabled` and `discord_webhook` to `saved_plan`. Use a local database
for development. The normal production build runs the account migration when a database URL is set.

On your saved plan, open **Discord or Slack alerts** and paste an incoming webhook URL. In Discord, it is
in the channel's **Integrations** settings. In Slack, create an app with **Incoming Webhooks** turned on
and add it to a channel. Save it, then use **Send test message** to test the saved destination. Enable alerts and **Check every day** to receive changes from the daily job. Pausing keeps the
webhook for later. Removing clears it and keeps alerts off. Test messages work with alerts paused.

### Optional team destination

Open an approved saved plan and copy its ID from `/plans/<id>`. Turn on **Check every day** for the plan.
Set `FACTLOCK_DISCORD_PLAN_IDS` to the approved IDs separated by commas. Set
`FACTLOCK_DISCORD_WEBHOOK_URL` to the incoming webhook URL for the target Discord channel.
Keep both variables server-side and set them in the deployment environment used by the daily job.
Configure only plans approved for sharing in that channel.
The team destination applies only to allowlisted plans that have never overridden notification settings.
An owner who pauses, removes, or has an unreadable personal webhook stays off the team destination.

Run `node --env-file=.env scripts/discord-test.ts exchange-rate` to preview a sample message locally.
Add `--send` to deliver the **[TEST]** message through the configured webhook. The sample command
uses neither a database nor Produck and does not use the saved-plan allowlist.

For scheduled testing, deploy with accounts and cron configured. Open the saved plan and use
**Check now** to create a baseline, then wait for the daily check. An alert is sent only if
a comparable assumption's status changes. Links open the saved plan and require its owner's account.
The daily job saves the report first, then claims at most one delivery attempt for that check.
It does not retry a failed or uncertain delivery.
