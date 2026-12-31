# FactLock

Plans often depend on facts checked only once. A release may assume a pinned package has no known advisories. A field visit may depend on rain staying below a limit. When the facts change, the people carrying out the plan need to know which decision to revisit.

FactLock puts assumptions and their dependencies in a small JSON plan. Users choose what to check and what result they can accept. Each completed check records evidence, a source, and a timestamp. A broken assumption highlights every plan part that depends on it, including indirect dependencies. An unavailable or inconclusive answer remains unchecked.

Anyone can check a plan on the website without an account. Signing in with GitHub lets people save plans, have them checked every day and see what changed since the last check.

## How we built it

FactLock's checkers describe what they need in terms like “latest exchange rate between two currencies.” The engine uses Produck to search for eligible routes and execute requests. Checkers validate the returned evidence, and the engine applies the limit and records the trace. The trace gives viewers a way to see where the evidence came from and whether the engine retried a request or used a backup route.

Saved plans live in a Postgres database. Only the server records checks, from its own live runs, so a browser can't submit a result. Editing a plan means its last check no longer counts as current, and a daily check that failed or didn't finish is reported as that.

The app and CLI share the plan format and public engine interface. A GitHub workflow can recheck a plan kept in a repository and publish a small report for a GitHub-backed badge. The fixture suite covers provider responses and failure cases. The shipped example plans document captured expectations separately from live outcomes. In one live run on 31 December 2026, the six-check sample plan took 26 Produck steps.

## Related tools

- GitHub Dependabot alerts flag known vulnerabilities in a repository's dependency graph. FactLock checks a version named in a planning assumption and connects that check to a downstream decision such as release approval. [Dependabot alerts](https://docs.github.com/en/code-security/concepts/supply-chain-security/dependabot-alerts)
- Crossref Crossmark exposes registered corrections, retractions, and updates to research records. FactLock's paper check uses OpenAlex's retraction flag as one condition that a wider research plan can depend on. [Crossmark](https://www.crossref.org/crossmark/)
- decision-ripple is an open-source project that maps decisions to assumptions. From its README, people enter the news themselves. [decision-ripple](https://github.com/charlottebepbop/decision-ripple)
- DecisionX monitors decisions for large organisations. [DecisionX](https://decisionx.ai/definitions/what-is-decision-monitoring)

Tracking the assumptions behind a decision is not our invention. Our difference is that FactLock checks them automatically against live public sources through Produck.

FactLock covers six specific kinds of assumptions. Results reflect available provider data and the time of the check. A missing registry record, unavailable route, or incomplete forecast can leave a check unresolved. FactLock doesn't send alerts yet, so changes to a saved plan appear in its history. The report gives the user evidence to review before acting.
