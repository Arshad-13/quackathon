# Daily checks and badge

Place the monitored plan at `factlock.json` on the repository's public `main` branch. The workflow runs at 02:17 UTC daily, after pushes that change the plan, and on manual dispatch from `main`. GitHub requires the workflow on the default branch before it can be scheduled or manually dispatched. Without a `factlock.json` it posts a notice and saves nothing.

Do not add `factlock.json` to `main` before the live engine is connected, because the sample results would be published as real ones.

Add the repository Actions secret `PRODUCK_API_KEY`. The job uses GitHub's built-in `GITHUB_TOKEN` with `contents: write` to update `factlock-results.json` on `main`. Repository rules must permit that write. The workflow saves a completed report before failing for a broken assumption. An invalid plan, a fatal check, a crash or an unreadable report is saved as `{"version":1,"checkedAt":"...","failed":true}` before the job fails, so an old green badge does not stay. The job runs no `npm ci`: the command imports only our own files and `node:` modules.

If Vercel deploys from `main`, set its ignored build step so that commits that change only `factlock-results.json` don't cause a deployment.

The public SVG is served at `/api/badge`. It reads only `main/factlock-results.json` from `raw.githubusercontent.com`. The default source is `Arshad-13/quackathon`. Set the server-side `FACTLOCK_BADGE_REPOSITORY` to `owner/repo` when using a different public repository. Reports older than 36 hours are shown as stale, and a failed report shows "Last check failed". A report may be up to 5 minutes ahead of the server's clock. The server remembers each badge for 60 seconds, and browsers and CDNs may keep it as long, but never past the moment its report becomes stale.

Run `node src/cli.ts check factlock.json` for a human-readable report. Add `--json` for the public report format with the UTC check time and statuses in plan order. Exit codes are 0 for no broken assumptions, 1 for broken assumptions, 2 for invalid usage or plan input and 3 for fatal execution failure. Unchecked assumptions emit a warning.

The CLI uses the engine's reported timestamp. The sample engine produces sample dates and results until Phase 2 wires the live engine. Enable the public badge for live monitoring after that connection is deployed.
