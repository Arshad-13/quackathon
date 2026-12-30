# Demo script

Target length **2 minutes 35 seconds**. Use the developer example to show a broken assumption and its downstream effect.

Before recording, verify the demo plan on the connected build. Capture one complete provider trace and confirm the current verdicts. If you use the shipped sample results, label the footage **Sample data** and describe the values as sample evidence. Keep credentials and provider connection screens out of the recording.

| Time | Show | Say |
| --- | --- | --- |
| 0:00–0:20 | Open FactLock and show the developer plan. | “A release plan depends on facts that can change. Here, the release depends on what we know about two pinned packages.” |
| 0:20–0:45 | Import the developer example or load the pre-entered plan. Point to the zero-advisory limit and the links from dependency review to release approval. | “Each assumption has a limit. We link it to the part of the plan it supports, so a failed check tells us where to look.” |
| 0:45–1:25 | Run the checks and expand the lodash result. Point to the observed value, limit, source, timestamp, and Produck trace. | “Produck searches for a route and executes the request. FactLock checks the returned evidence against the limit. The report keeps the source and the time of the check.” |
| 1:25–1:55 | Highlight the affected plan parts. If a check is unchecked, point to its reason. | “The broken lodash check reaches dependency review and release approval. When evidence is missing, FactLock says ‘Couldn’t check.’ Only a broken check marks downstream parts for review.” |
| 1:55–2:20 | Show the daily report and badge if the workflow is configured. Otherwise show the downloadable plan file or the example JSON. | “The same plan can be saved as JSON. The daily-check workflow can recheck that file and publish the latest status for the badge.” |
| 2:20–2:35 | End on the affected plan parts and project name. | “Now the team knows which decision to reopen and which evidence to inspect.” |

If a live provider is unavailable during recording, show the unchecked result or use clearly labeled sample footage. Leave room for transitions before the three-minute cutoff.
