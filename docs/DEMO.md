# Demo script

Target length **2 minutes 45 seconds**. Use the developer example to show a broken assumption and its ripple effect.

## Before recording

- Set `PRODUCK_API_KEY` on the server. Every check on the results page is live.
- Run [the developer example](../examples/developer.json) once and confirm the verdicts. On 31 December 2026, about 1 AM IST, lodash was broken (2 known vulnerabilities) and is-odd held (0). Live values can change.
- One visitor can start 6 new or edited plans a minute. Wait a minute if you hit the limit.
- The same plan checked again within 2 minutes shows the saved answer, with the same check time, if nothing was left unchecked.
- Start with an empty builder, or be ready to choose **Continue without saving** if asked after importing.
- Sign in before recording. Save the developer example, open it from **My plans**, choose **Check now** and turn on **Check every day**. Do this the day before if you can, so the history also has a daily check.
- Your GitHub name shows in the menu and on **My plans**.
- Keep keys, Discord and Slack webhook addresses, the GitHub sign-in page and provider connection screens out of the recording.

| Time | Show | Say |
| --- | --- | --- |
| 0:00–0:20 | The home page, then **Build a plan**. | “A release plan depends on facts that can change. Tell FactLock what your plan depends on, and it tells you when to rethink.” |
| 0:20–0:45 | **Import** the developer example. Point to the two package checks and the lines from Dependency review to Release approval. | “Each assumption has a limit: here, no known vulnerabilities. We link it to the part of the plan it supports.” |
| 0:45–1:20 | Choose **Check plan**. Expand the lodash result. Point to the reading, limit, source and check time. | “These checks run live. FactLock compares the evidence with the limit, and keeps the source and the time.” |
| 1:20–1:50 | Show **The ripple effect**. Select Release approval. | “The broken lodash check reaches Dependency review, and then Release approval. When evidence is missing, FactLock says ‘Couldn’t check.’ Only a broken check marks plan parts.” |
| 1:50–2:20 | Scroll to the bottom, open **How Produck did this**, then open the lodash steps. | “Produck searches for a route and then executes it. This check uses OSV for advisories and reads deps.dev to confirm the version exists. Every step is listed, including retries and backups.” |
| 2:20–2:35 | Open the menu, choose **My plans**, then the saved plan. Point to **Check every day** and scroll to **History**. | “Save the plan, and FactLock checks it again every day and keeps a history of what changed. You only need an account for saving, not for checking.” |
| 2:35–2:45 | Scroll up to **The ripple effect** on the same page and end there. | “Now the team knows which decision to reopen and which evidence to check.” |

**Optional opening:** to show a written plan, replace the **Import** step with **Paste written plan**. Paste “Our release uses the npm packages lodash 4.17.21 and is-odd 3.0.1. Neither may have known vulnerabilities. The dependency review relies on both, and release approval relies on the review.” Say “Describe the plan in plain words. AI suggests the checks, you confirm them, and live sources decide the result.” Try it once before recording, because the suggestions can vary.

If a live service is unavailable during recording, show the **Couldn't check** result and its reason, or record again later. The total leaves 15 seconds before the three-minute cutoff.
