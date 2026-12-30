# FactLock

Plans often depend on facts checked only once. A release may assume a pinned package has no known advisories. A field visit may depend on rain staying below a limit. When the facts change, the people carrying out the plan need to know which decision to revisit.

FactLock puts assumptions and their dependencies in a small JSON plan. Users choose what to check and what result they can accept. Each completed check records evidence, a source, and a timestamp. A broken assumption highlights every plan part that depends on it, including indirect dependencies. An unavailable or inconclusive answer remains unchecked.

## How we built it

FactLock's checkers describe what they need in terms like “latest exchange rate between two currencies.” The engine uses Produck to search for eligible routes and execute requests. Checkers validate the returned evidence, and the engine applies the limit and records the trace. The trace gives viewers a way to see where the evidence came from and whether the engine retried a request or used a backup route.

The app and CLI share the plan format and public engine interface. The daily workflow can recheck a saved plan and publish a small report for a GitHub-backed badge. The fixture suite covers provider responses and failure cases. The shipped example plans document captured expectations separately from live outcomes.

## Related tools

- GitHub Dependabot alerts flag known vulnerabilities in a repository's dependency graph. FactLock checks a version named in a planning assumption and connects that check to a downstream decision such as release approval. [Dependabot alerts](https://docs.github.com/en/code-security/concepts/supply-chain-security/dependabot-alerts)
- Crossref Crossmark exposes registered corrections, retractions, and updates to research records. FactLock's paper check uses OpenAlex's retraction flag as one condition that a wider research plan can depend on. [Crossmark](https://www.crossref.org/crossmark/)

FactLock covers six specific kinds of assumptions. Results reflect available provider data and the time of the check. A missing registry record, unavailable route, or incomplete forecast can leave a check unresolved. The report gives the user evidence to review before acting.
