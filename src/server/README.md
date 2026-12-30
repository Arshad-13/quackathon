# Plan verification API

The results page sends a same-origin `POST /api/check` with an `application/json` UTF-8 body containing the plan. A completed check returns a `PlanReport` with HTTP 200, including any individual `unchecked` results. Errors return `{ "error": "…" }`. Successful responses include `X-FactLock-Cache` with `miss`, `shared`, or `hit`. The report and every result retain their original `checkedAt` timestamps.

| Status | Meaning |
| --- | --- |
| 400 | Missing, malformed or invalid plan |
| 403 | Missing or disallowed origin |
| 405 | Unsupported method |
| 408 | Request body timed out |
| 413 | Request body exceeds 32 KiB |
| 415 | Unsupported media type or encoding |
| 429 | Rate or concurrency limit reached, with `Retry-After` in seconds |
| 503 | The engine could not complete the plan |
| 504 | The engine exceeded the API response deadline |

## Deployment

- The browser should use a relative URL and let the browser supply the `Origin` header. The API rejects cross-origin browser requests and provides no CORS grants.
- Next development allows loopback origins on the configured server port. For `next start` and custom production domains, set the server-side `FACTLOCK_ORIGINS` variable to the exact browser origins, separated by commas, without trailing slashes. Vercel-generated deployment, branch and production hostnames are also accepted when Vercel exposes its system environment variables.
- Vercel deployments use the single IP from `x-vercel-forwarded-for`, which Vercel supplies at the platform boundary. Other deployments and requests without a usable Vercel IP use one anonymous bucket. Host and generic forwarding headers carry no trust. Origin headers can be forged by non-browser clients, so rate limiting applies independently.
- The application limits are per running Node instance. Use a Vercel Firewall rate limit for `POST /api/check` to apply a shared ingress limit across instances. Keep the Produck key in server-only environment configuration.

## Resource limits and cache

- The body is limited to 32 KiB of UTF-8 and has five seconds to arrive. This accommodates the shared plan size limits while bounding parsing work.
- The rolling one-minute limits are 12 allowed-origin requests per visitor and 120 per instance. Only new executions count against the separate budget of three per visitor and 12 per instance. At most two plans run at once. The current engine can run five checks per plan concurrently and retry Produck calls up to three times, so plan limits alone cannot guarantee an exact provider-call budget.
- A response may wait up to 53 seconds for the engine. The Next deployment budget is 60 seconds. If the HTTP deadline expires, the active job retains its execution slot until it settles, and its late result is discarded. The engine remains responsible for per-check timeouts and partial results. Cancellation and partial recovery at the whole-plan deadline require extending the public `runPlan` contract.
- Identical normalized plans from the same visitor bucket share in-flight work. A SHA-256 identity includes the full normalized plan, including its limits, names, statements, IDs, and dependency graph. Anonymous callers share a bucket, and a cache match still requires supplying the same full normalized plan. Responses use `private, no-store` for browsers and intermediaries.
- Complete reports are kept for two minutes, up to 64 reports with a 64 KiB maximum per cached report. Reports containing `unchecked` results and failed executions are excluded from the completed cache. Within a plan, identical type, input and limit combinations run once. Observation reuse across distinct thresholds needs an engine-level observation interface.
- The public report preserves known provider links, result evidence and Produck trace actions, routes, outcomes and timing. The API exposes recognized plain-language diagnostics and replaces other failure details with a generic reason. Update the public report projection when adding trusted provider links or static diagnostics.
