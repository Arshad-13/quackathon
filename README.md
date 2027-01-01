# FactLock

**Check the facts your plan depends on. See what changes when one no longer holds.**

<p align="center">
  <a href="https://factlock.vercel.app">Live application</a> ·
  <a href="https://drive.google.com/file/d/1VwZYX9quZ6Ww8vfkXnzpiCKmMKIW2okk/view?usp=drive_link">Demo video</a> ·
  <a href="docs/DEMO.md">Demo script</a>
</p>

<p align="center">
  <img src="public/home.png" alt="FactLock home page showing a sample assumption and its current status" width="900">
</p>

FactLock turns a plan's assumptions into checks against public data. Each check has a threshold, evidence, source, observation time, and a trace of how its data was found. Link assumptions to plan components to see which decisions need review when a check breaks.

## How it works

```mermaid
flowchart LR
    Browser["Plan builder and report"] --> API["Next.js API and validation"]
    API --> Engine["Execution engine and checkers"]
    Engine <-->|search and execute| Produck["Produck router"]
    Produck --> Sources["Public data services"]
    Engine --> Report["Evidence, verdicts, and plan impacts"]
    Report --> Browser
```

The browser edits and reviews plans. The server validates each request and runs the shared engine. Produck discovers and executes provider routes. FactLock validates the observations, applies each plan's threshold, and returns a report with dependency impacts.

## What you can do

### Build and verify plans

- Check six assumption types: **exchange rates**, **package security**, **paper retractions**, **company status**, **rainfall**, and **road distance**.
- Start with one of three examples, create a plan by hand, or import and download a `factlock.json` plan.
- Add, edit, and remove assumptions and plan components. Connect checks to components to model direct and indirect dependencies.
- See **Holds**, **At risk**, **Broken**, or **Couldn't check**. Missing or unreliable evidence stays unchecked. A positive upper limit becomes at risk when 90% or more is used and the limit still holds. Broken assumptions show the affected parts of the plan.
- Inspect each source, observed value, threshold, timestamp, and Produck search and execution trace.
- Use **What if the limit were...** to preview a different numeric threshold and its impact without running providers again.

<table width="100%" cellspacing="12" cellpadding="0">
  <tbody>
    <tr>
      <td width="50%" valign="top"><img src="public/plan.png" alt="FactLock plan builder with six assumptions connected to plan components" width="440"></td>
      <td width="50%" valign="top"><img src="public/check.png" alt="FactLock verification report summarizing assumption statuses and affected plan parts" width="440"></td>
    </tr>
  </tbody>
</table>

| Check | Live data route |
| --- | --- |
| Exchange rate | Frankfurter |
| Package security | OSV advisories and package-version evidence |
| Paper retraction | OpenAlex |
| Company status | GLEIF |
| Rainfall forecast | Open-Meteo place lookup and forecast |
| Road distance | Open-Meteo place lookup and GraphHopper routing |

The engine uses Produck search and execution for provider access. It retries and uses supported backup routes where available. If it cannot establish trustworthy evidence, the result is **Couldn't check**, not a guessed verdict.

<table width="100%" cellspacing="12" cellpadding="0">
  <tbody>
    <tr>
      <td width="50%" valign="top"><img src="public/evidence.png" alt="FactLock evidence panel showing readings, thresholds, sources, and statuses" width="440"></td>
      <td width="50%" valign="top"><img src="public/produck.png" alt="FactLock Produck execution trace showing provider search and execution steps" width="440"></td>
    </tr>
  </tbody>
</table>

### Start from written prose

In the builder, choose **Paste written plan**. An optional configured LLM proposes supported checks, limits, plan components, and dependencies. It calls out missing or ambiguous details and lets you edit or remove suggestions before using the plan. Deterministic application code handles derived arithmetic such as an exchange-rate cap from a purchase budget. The LLM drafts the plan; the existing verification engine produces every verdict.

### Save, monitor, and notify

Checking a plan does not require an account. With accounts configured, sign in using GitHub or Google to save plans, run a check on demand, enable daily checks, and review status history. Each saved plan can store one private Discord or Slack incoming webhook and send a test message. Scheduled checks send a summary when an assumption changes status. See [account, database, and notification setup](docs/ACCOUNTS.md).

### Automate from GitHub or a terminal

- **GitHub monitoring:** the workflow checks `factlock.json` daily, on plan changes, or by manual dispatch. It saves a sanitized report before setting a failing job status for broken assumptions. The `/api/badge` endpoint displays the latest report and marks stale or failed reports. See [workflow and badge setup](app/api/badge/README.md).
- **CLI:** run the same plan through the engine with a readable report or `--json` output. Exit codes distinguish success, broken assumptions, invalid input, and fatal execution errors. Unchecked checks warn without turning the run into a broken verdict.

## Try it locally

Requirements: Node.js 24 and npm.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Set `PRODUCK_API_KEY` in `.env.local` to enable live verification. The key is server-side. Get a key from the [Produck quickstart](https://agentic.tryproduck.com/quickstart). The site and plan builder can be explored without it, but live checks need it.

Optional features need their corresponding server-side configuration:

| Feature | Configuration |
| --- | --- |
| Written-plan extraction | `FACTLOCK_LLM_URL`, `FACTLOCK_LLM_MODEL`, and, if required by the provider, `FACTLOCK_LLM_API_KEY`. Use an OpenAI-compatible chat completions endpoint with structured JSON output. See [LLM setup](docs/NATURAL_LANGUAGE_PARSING.md). |
| Accounts and saved plans | `DATABASE_URL`, `BETTER_AUTH_SECRET`, and an OAuth provider's client ID and secret. GitHub is supported; Google is optional. Configure the provider callback as `/api/auth/callback/github` or `/api/auth/callback/google`. |
| Personal Discord and Slack webhooks | `FACTLOCK_DISCORD_ENCRYPTION_KEY`, a stable 32-byte key encoded as 64 hexadecimal characters. Webhook destinations are encrypted at rest. |
| Daily account checks | `CRON_SECRET` for `/api/cron/daily`, plus a hosting scheduler configured to call the route daily. |
| Repository badge | Optional `FACTLOCK_BADGE_REPOSITORY=owner/repo` when the monitored public repository is not the default. |

Accounts, LLM extraction, and notifications are optional. Without their configuration, the core builder and manual plan checking remain available. Set `FACTLOCK_ORIGINS` to the trusted site origin when deploying LLM extraction. For the global team webhook fallback, use `FACTLOCK_DISCORD_WEBHOOK_URL` with the comma-separated `FACTLOCK_DISCORD_PLAN_IDS` allowlist. Personal destinations take precedence and are never sent to that fallback. Full details are in [account and notification setup](docs/ACCOUNTS.md).

## Example plans

Open an example in the builder and choose **Check plan**. Provider results can change; the examples guide the scenario, not a guaranteed live verdict.

| Example | Scenario |
| --- | --- |
| [Researcher](examples/researcher.json) | Paper screening and a fieldwork rainfall limit |
| [Developer](examples/developer.json) | Pinned npm packages and known advisories |
| [Small business](examples/small-business.json) | Currency budget, supplier status, and road distance |

See [captured evidence and expected behavior](examples/README.md) for fixture-backed context.

## CLI and development checks

```sh
node --env-file=.env.local src/cli.ts check examples/researcher.json
node --env-file=.env.local src/cli.ts check examples/researcher.json --json

npm test
npm run typecheck
npm run build
```

The CLI reads a plan file and uses the same execution engine as the web API. `--json` prints machine-readable output for automation. Exit codes are `0` for no broken assumptions, `1` for a broken assumption, `2` for invalid usage or a plan, and `3` for a fatal execution failure. Unchecked assumptions warn without failing the run. The build command runs the configured database migration step when database configuration is present.

## Project notes

- [Accounts, saved plans, daily checks, and Discord or Slack](docs/ACCOUNTS.md)
- [Written-plan extraction and LLM configuration](docs/NATURAL_LANGUAGE_PARSING.md)
- [GitHub workflow, CLI output, and badge](app/api/badge/README.md)
- [Example plans and captured evidence](examples/README.md)
- [Demo script](docs/DEMO.md)
- [Project write-up](docs/WRITEUP.md)

[![Daily verification](https://factlock.vercel.app/api/badge)](factlock.json)
