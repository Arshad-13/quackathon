# FactLock

[![FactLock daily check](https://factlock.vercel.app/api/badge)](factlock.json)

**Tell it what your plan depends on, and it tells you when to rethink.**

**Live site: [factlock.vercel.app](https://factlock.vercel.app)**

TODO: add the video link.

FactLock checks the assumptions your plan depends on. Give each assumption a limit, link it to the parts of the plan it supports, and see what needs revisiting when the evidence changes.

```mermaid
flowchart LR
    plan["Plan with assumptions and limits"] --> discover["Produck searches for a data route"]
    discover --> retrieve["Produck executes the selected route"]
    retrieve --> verify["FactLock compares evidence with the limit"]
    verify --> report["Report shows evidence, time, and affected plan parts"]
```

For example, a team preparing a release can check its pinned dependencies for known advisories. If a check is broken, FactLock follows the dependency links through dependency review to release approval. If the provider cannot supply usable evidence, the result is **Couldn't check**.

You can check a plan without an account. Sign in with GitHub to save it, and FactLock checks it again every day and keeps a history of what changed.

## Try it locally

Use Node.js 24. From the repository root:

```sh
npm ci
npm run dev
```

The checks run live through Produck, so the server needs your own key. Get one at [agentic.tryproduck.com/quickstart](https://agentic.tryproduck.com/quickstart). Copy [.env.example](.env.example) to `.env.local` and fill in `PRODUCK_API_KEY`. Git ignores that file. A `PRODUCK_API_KEY` environment variable also works. On Windows, a key saved with `setx` is found too. Never commit a key.

Accounts are optional. Without a database and a sign-in app, the site runs without them. To set them up, see [Accounts](docs/ACCOUNTS.md).

Two more features are optional and stay hidden until they are set up: turning a written plan into suggested checks, which needs an AI service ([setup](docs/NATURAL_LANGUAGE_PARSING.md)), and Discord or Slack alerts ([setup](docs/ACCOUNTS.md#discord-and-slack-alerts)).

| Page | What it does |
| --- | --- |
| [localhost:3000](http://localhost:3000) | Home page with sample readings |
| [localhost:3000/build](http://localhost:3000/build) | Plan builder: load an example, import or download a plan, and drag checks onto plan parts |
| [localhost:3000/results](http://localhost:3000/results) | Checks your saved plan live and shows the evidence and the ripple effect. Number limits can be tried with "What if the limit were…". "How Produck did this" is at the bottom |
| [localhost:3000/plans](http://localhost:3000/plans) | Your saved plans, when accounts are set up |

In the builder, import one of these examples and choose **Check plan**.

| Example | Checks |
| --- | --- |
| [Researcher](examples/researcher.json) | Screen two papers for retraction and check a fieldwork rain limit |
| [Developer](examples/developer.json) | Compare known advisories for two pinned npm dependencies |
| [Small business](examples/small-business.json) | Check a currency budget, legal-entity status, and a driving distance |

See the [example evidence and expected results](examples/README.md) before comparing outcomes.

## Start from a written plan

In the builder, choose **Paste written plan** and describe your plan in plain words. An AI service suggests the checks, limits and connections, and asks about anything unclear. You review and edit the suggestions before using them. The AI only drafts the plan: every verdict still comes from a live source through Produck. A budget limit, such as INR 140,000 for a USD 1,500 purchase, is calculated in our code, not by the AI.

## How checks work

FactLock supports exchange rates, package advisories, paper retractions, company status, rainfall forecasts, and driving distance. Each checker validates the provider response. The engine records the source, time, and search and execution trace, then evaluates the value against the plan's limit.

- **Holds** means the evidence is within the limit.
- **At risk** means a positive upper limit is at least 90% used and still holds.
- **Broken** means the evidence violates the limit. Linked plan parts are marked for review.
- **Couldn't check** means the evidence was missing or unreliable.

## How FactLock uses Produck

FactLock calls Produck's hosted MCP router, using two tools:

- `search`: each step describes what it needs in words, such as "latest exchange rate between two currencies". The engine takes the first route found that the checker knows how to read, and skips services that still need connecting.
- `execute`: the engine calls that route and hands the answer to the checker.

One check can take several steps and more than one service:

| Check | Steps |
| --- | --- |
| Exchange rate | Frankfurter |
| Package security | OSV for advisories, and Firecrawl to read the deps.dev page and confirm the version exists |
| Research paper | OpenAlex |
| Company status | GLEIF, page by page if needed |
| Rain forecast | Open-Meteo place lookup, then forecast |
| Road distance | Open-Meteo place lookup for both ends, then GraphHopper |

## When a service fails

- Temporary errors, such as a busy or unreachable service, are retried after a short wait.
- If search finds nothing usable or does not answer, FactLock uses a tested backup route.
- If a call fails, a second route is tried where there is one. Exchange rates have two Frankfurter routes. A package check can use a recent deps.dev page if OSV fails.
- Requests and checks have time limits.
- With no trustworthy answer, the result is **Couldn't check**, not a guess.

The website also protects the shared key. Identical plans share one running check, and a report with no unchecked result is reused for 2 minutes. Each visitor can start 6 new plan checks a minute.

## Accounts

Sign in with GitHub on the [live site](https://factlock.vercel.app/plans). The first sign-in creates the account, and FactLock never sees a password.

- **Save** up to 10 plans and open them on any device.
- **Check every day** rechecks up to 3 of them once a day, through Produck like any other check.
- **History** shows what changed between checks, such as an assumption going from Holds to Broken. A check that failed or didn't finish is shown as that, never as a result.
- **Discord or Slack alerts** send a message to your own channel when a daily check finds a change, such as Holds to Broken. Add a webhook under **Discord or Slack alerts** on a saved plan. Each plan sends to one channel.
- **Delete** one plan, or your account with everything in it.

Each change is sent at most once and isn't retried, so the plan's history is the complete record. The [privacy page](https://factlock.vercel.app/privacy) lists what an account stores.

## Check from the terminal

```sh
node src/cli.ts check examples/researcher.json
```

The command does not read `.env.local` by itself. Set `PRODUCK_API_KEY` in your shell, or run `node --env-file=.env.local src/cli.ts check examples/researcher.json`. It exits with 1 when an assumption is broken.

## Daily check and badge for a repository

A plan can also live in a GitHub repository, with no account. A GitHub workflow rechecks the plan saved as [factlock.json](factlock.json) on `main` every day, and the badge at `/api/badge` shows the latest result. Ours watches FactLock itself: do the packages it's built with have known vulnerabilities? See [how to set up the daily check and badge](app/api/badge/README.md).

## Tests

```sh
npm test
npm run typecheck
npm run build
```

[Implementation plan](docs/PLAN.md) · [Accounts](docs/ACCOUNTS.md) · [Demo script](docs/DEMO.md) · [Project write-up](docs/WRITEUP.md) · [Phase 3 test inputs](examples/DIFFICULT-INPUTS.md)
