# Natural-language plan parsing

In the builder, choose **Paste written plan**, enter your plan, and select **Extract assumptions**. Review the proposed plan name, checks, limits, parts and dependencies. Edit or remove suggestions before selecting **Use suggested plan**. The builder asks before replacing an existing draft. Checking the confirmed draft uses the same Produck-backed verification pipeline as a manually built plan.

Try:

> We are conducting field research in Pune, Maharashtra, India. Equipment costs USD 1,500 and our maximum equipment budget is INR 1,40,000. We need at most 10 mm of rain over three days starting today, and the site in Pune must be within 180 km of Mumbai by road. Our methodology depends on DOI 10.1038/nature14539.

The exchange-rate cap is computed in code from the two amounts, about 93.333 INR per USD, rounded down so the limit never exceeds the budget. Qualify ambiguous dollar currencies, places, and company names in the prose. Strict limits such as “below 10 mm” need clarification because FactLock numeric checks use inclusive bounds. Future-start rainfall windows and unsupported check conditions also need clarification. Only accepted suggestions appear in the draft. Review model interpretations before checking.

## Inference configuration

The existing Produck catalogue exposes managed Mistral and Together chat routes. Neither was connected or verified as free during development. Configure a server-side endpoint that accepts OpenAI-compatible chat completion requests and JSON-object mode and returns a JSON string in the first choice's message content.

| Variable | Meaning |
| --- | --- |
| `FACTLOCK_LLM_URL` | Full chat completions URL. Use HTTPS, or HTTP for loopback development. |
| `FACTLOCK_LLM_MODEL` | Model identifier accepted by that endpoint. |
| `FACTLOCK_LLM_API_KEY` | Optional bearer token. Required if the chosen provider requires it. |
| `FACTLOCK_ORIGINS` | Existing origin allowlist for deployed instances. Set it for local production-mode testing when no deployment origin is supplied. |

Keep these variables server-side. Provider pricing and model availability depend on the configured endpoint. No inference defaults are selected. Pasted prose is sent to that endpoint only when the user requests extraction. Without configuration, the button is hidden and plans are built by hand as before.

Run `node --test test/parsing/plan.test.ts` for fixture-backed extraction and verification tests.
