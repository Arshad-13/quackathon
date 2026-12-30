# FactLock

FactLock checks the assumptions your plan depends on. Give each assumption a limit, link it to the parts of the plan it supports, and see what needs revisiting when the evidence changes.

```mermaid
flowchart LR
    plan["Plan with assumptions and limits"] --> discover["Produck searches for a data route"]
    discover --> retrieve["Produck executes the selected route"]
    retrieve --> verify["FactLock compares evidence with the limit"]
    verify --> report["Report shows evidence, time, and affected plan parts"]
```

For example, a team preparing a release can check its pinned dependencies for known advisories. If a check is broken, FactLock follows the dependency links through dependency review to release approval. If the provider cannot supply usable evidence, the result is **Couldn't check**.

## Try it locally

Use Node.js 24 or newer. From the repository root:

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000) for the plan and [localhost:3000/results](http://localhost:3000/results) for the sample report. On the current base branch, these pages show sample data. Once the builder and live engine are connected, import an example, run its checks, and open the results.

| Example | Checks |
| --- | --- |
| [Researcher](examples/researcher.json) | Screen two papers for retraction and check a fieldwork rain limit |
| [Developer](examples/developer.json) | Compare known advisories for two pinned npm dependencies |
| [Small business](examples/small-business.json) | Check a currency budget, legal-entity status, and a driving distance |

See the [example evidence and expected results](examples/README.md) before comparing outcomes.

## How checks work

FactLock supports exchange rates, package advisories, paper retractions, company status, rainfall forecasts, and driving distance. The engine uses Produck's `search` to discover an eligible route and `execute` to fetch evidence. Each checker validates the provider response. The engine records the source, time, and search and execution trace, then evaluates the value against the plan's limit.

- **Holds** means the evidence is within the limit.
- **At risk** means a positive upper limit is at least 90% used and still holds.
- **Broken** means the evidence violates the limit. Linked plan parts are marked for review.
- **Couldn't check** means the evidence was missing or unreliable.

For live integration, configure `PRODUCK_API_KEY` as a server-side environment variable. See [.env.example](.env.example) for the variable name. The [daily checks and badge plan](docs/PLAN.md#bundle-h-daily-checks-and-badge-m) covers the scheduled workflow, CLI, and badge.

```sh
npm test
npm run typecheck
npm run build
```

[Implementation plan](docs/PLAN.md) · [Demo script](docs/DEMO.md) · [Project write-up](docs/WRITEUP.md) · [Phase 3 test inputs](examples/DIFFICULT-INPUTS.md)
