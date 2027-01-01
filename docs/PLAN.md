# FactLock: implementation plan

**Tell it what your plan depends on, and it tells you when to rethink.**

Submissions close **1 January, 8:00 PM IST**. We aim to submit by **6:00 PM**.

## 1. What we must accomplish

We are finished when all of these are true:

- [ ] Anyone can open the website, enter a plan with assumptions, and get live results.
- [ ] All six assumption types work with real data.
- [ ] Every result shows the live value, the limit, the source and the time it was checked.
- [ ] A failed service shows "Couldn't check". It never shows "Broken".
- [ ] The app finds its APIs through Produck `search`, calls them through `execute`, and shows this on screen.
- [ ] Results show which parts of the plan a broken assumption affects.
- [ ] A saved plan is re-checked daily by GitHub, and has a live badge.
- [ ] The repo is public, has no secrets, and has a clear README.
- [ ] The demo video is under 3 minutes, and the write-up is submitted.

### The six assumption types

| Type | Example | Service |
|---|---|---|
| `exchange_rate` | $1 costs at most ₹86 | Frankfurter |
| `package_security` | lodash 4.17.21 has no known vulnerabilities | OSV, plus Firecrawl to confirm the package exists |
| `paper_status` | This paper has not been retracted | OpenAlex |
| `company_status` | This supplier is an active registered company | GLEIF |
| `weather` | At most 10 mm of rain in Pune over the next 3 days | Open-Meteo (place lookup, then forecast) |
| `road_distance` | Pune is under 180 km from Mumbai by road | Open-Meteo place lookup, then GraphHopper |

### Not in scope

User accounts, a database, payments, mobile apps, and more than six types. Plans live in the
user's browser or in a downloaded `factlock.json` file. Daily checks run on plans saved in a
GitHub repo. On the website, people re-check with a button.

## 2. How the work is organised

| Phase | What happens | Who | Finish by |
|---|---|---|---|
| **0. Foundation** | Agree the shared data shapes, sample data and empty pages | One person | 30 Dec, night |
| **1. Build** | Nine independent bundles, A to I | Everyone, in parallel | 31 Dec, 6 PM |
| **2. Connect** | Replace sample data with the real engine | One person, others on call | 31 Dec, 9 PM |
| **3. Test and fix** | Three independent test bundles | Everyone, in parallel | 1 Jan, 11 AM |
| **4. Submit** | Three independent bundles, then submit together | Everyone | 1 Jan, 6 PM |

Phases 0 and 2 can't be split up. They are kept small so that nobody waits long.
**No new features after Phase 2 ends.**

### Rules that keep bundles independent

1. **Only edit the files your bundle owns.** They are listed in each bundle.
2. **Shared files are frozen after Phase 0:** `src/types.ts`, `src/samples/`, `package.json`,
   `tsconfig.json`, `src/plan/store.ts`, `app/layout.tsx`, `app/status-label.tsx` and `app/globals.css`. Need a change? Ask in the team chat first.
3. **Never wait for another bundle.** Use the sample data from Phase 0 instead.
4. **One branch per bundle,** such as `bundle/a-money-software-research`. Open a pull request into `main`.
5. **Before a pull request,** run `npm test` and `npm run typecheck`. Both must pass.
6. **Never commit a key.** Never paste one in chat.
7. **Put your name in the table in section 5** before you start a bundle.

## 3. The shared contract

The contract is [`src/types.ts`](../src/types.ts). Read it before you start: it is short, and it is
what makes the bundles independent.

| Shared piece | Where | Used by |
|---|---|---|
| All data shapes | `src/types.ts` | Everyone |
| Sample plan and report, covering all four statuses | `src/samples/plan.ts`, `src/samples/report.ts` | C to I |
| 17 real API answers, with the request that produced each one | `src/samples/api/`, opened with `loadSample("weather")` | A, B |
| The label, fields and limit of each type | `src/checkers/` | A, B, E |
| `runPlan(plan)` gives a `PlanReport`. It calls live services, so tests pass a made-up router as the second argument | `src/engine/index.ts` | G, H |
| `validatePlan`, `findAffected`, `readPlanFile`, `writePlanFile` | `src/plan/` (stand-ins until D is merged) | E, G, H |
| `savePlan` and `loadPlan`, which pass a plan from page E to page F | `src/plan/store.ts` | E, F |
| `POST /api/check`: a plan in, a `PlanReport` or `{ error }` out | `app/api/check/route.ts` (stand-in until G is merged) | E, F |
| Colours and status labels | `app/globals.css`, `app/status-label.tsx` | E, F |

**How the two pages connect:** the builder calls `savePlan(plan)` and opens `/results`. The results
page calls `loadPlan()`, sends the plan to `/api/check`, and shows the answer.

**Bundle C exports** `runChecks(plan, { checkers, router })` from `src/engine/run.ts`, which gives a
`CheckResult[]`. Phase 2 calls it from `src/engine/index.ts`.

**In a checker,** `tools.use(step)` gives the service's answer. When there is no trustworthy value,
throw `new CheckProblem("a plain reason")`. The user sees that text next to "Couldn't check".

**Styles:** put them in a CSS module next to your component, such as `builder.module.css`.

**Imports** need the file ending, such as `"../types.ts"`. Pages that run in the browser must not
import from `src/engine/`, `src/key.ts` or `src/samples/load.ts`.

**Status rules**

| Status | Meaning |
|---|---|
| `holds` | The value is inside the limit |
| `at_risk` | A number is inside the limit but has used 90% or more of it. Only for positive `<=` limits |
| `broken` | The value is outside the limit |
| `unchecked` | We could not get a trustworthy value |

## 4. Phases, subtasks and bundles

Size: **S** small, **M** medium, **L** large. Inside a bundle, do the subtasks in order.

---

### Phase 0: Foundation (one person, before anything else)

**Already done:** private repo, Produck client (`src/router.ts`) with retries, clear errors and
backups, key loading (`src/key.ts`), 13 tests, and a live check (`npm run smoke`).

- [x] 0.1 Write `src/types.ts` from section 3.
- [x] 0.2 Set up the Next.js website and check that it builds together with the existing code.
- [x] 0.3 Install every package we expect to need, so nobody has to edit `package.json` later.
- [x] 0.4 Save real API answers for all six types in `src/samples/api/`.
- [x] 0.5 Write one sample plan and one sample report, covering all four statuses, in `src/samples/`.
- [x] 0.6 Create a stand-in `runPlan(plan)` in `src/engine/index.ts` that returns the sample report.
      Do the same for the three plan functions that Bundle D will fill in: `validatePlan`
      (`src/plan/validate.ts`), `findAffected` (`src/plan/ripple.ts`), and `readPlanFile` and
      `writePlanFile` (`src/plan/file.ts`). Bundles E, G and H can then call them from the start.
- [x] 0.7 Create `src/checkers/index.ts`, listing six placeholder checkers, one file each.
- [x] 0.8 Create empty pages, the shared layout, and the colours for each status.
- [ ] 0.9 Push to `main`. Everyone pulls and runs `npm install`, `npm test` and `npm run dev`.

**Done when:** all three of us can open the website locally and see the sample report data.

---

### Phase 1: Build (nine independent bundles, pick any)

#### Bundle A: Money, software and research checks (M)
**Owns:** `src/checkers/exchange-rate.ts`, `package-security.ts`, `paper-status.ts`, and their tests
**Works from:** the saved API answers in `src/samples/api/`

- [ ] A1 Exchange rate: currency codes in, rate out. Backup: Frankfurter's `/rates` route.
- [ ] A2 Package security: package, version and ecosystem in, number of known vulnerabilities out.
      **Careful:** OSV gives the same empty answer for a safe package and for one that does not exist.
      Confirm the package first by reading its deps.dev page through Firecrawl. It takes about 3
      seconds. See `package-exists.json` and `package-missing.json`: `metadata.statusCode` is 200 or 404.
- [ ] A3 Paper status: DOI in, retracted or not out. Accept a DOI typed as a full link.
- [ ] A4 Clear messages for bad input, such as an unknown currency or a DOI that does not exist.
- [ ] A5 Tests for each type: a normal answer, an empty answer, and a badly formed answer.

**Done when:** tests pass using saved answers. An unknown package or paper gives an error, never "safe".

#### Bundle B: Company, weather and distance checks (M)
**Owns:** `src/checkers/company-status.ts`, `weather.ts`, `road-distance.ts`, `src/checkers/place.ts`, and their tests
**Works from:** the saved API answers in `src/samples/api/`

- [ ] B1 Place lookup: a place name in, coordinates out. Show which place was matched.
- [ ] B2 Weather: place and number of days in (1 to 16), total rainfall in mm out.
- [ ] B3 Road distance: two places in, km out.
- [ ] B4 Company status: exact legal name in, registration status out. Missing from GLEIF means
      "couldn't check", because many real companies are not listed there. **Careful:** GLEIF also
      returns similar names, such as "Caerus Infosys Limited". Accept only the same name, ignoring
      capital letters. See `company-active.json`.
- [ ] B5 Tests for each type, including a place name that matches several cities.

**Done when:** tests pass using saved answers, and a wrong company match is never accepted.

#### Bundle C: The engine (L)
**Owns:** `src/engine/run.ts`, `src/engine/discover.ts`, `src/engine/judge.ts`, `src/router.ts`, and their tests
**Works from:** made-up checkers inside its own tests, and the existing `src/router.ts`

- [ ] C1 Discover: ask Produck `search` for a route, test it with `accept`, else use a backup route.
- [ ] C2 Remember found routes for a while, so repeat checks are faster.
- [ ] C3 `Tools.use`: run a step through `execute`, and record every action in the trace.
- [ ] C4 Judge: compare the value with the limit, and set the status and `limitUsed`.
- [ ] C5 Run all assumptions at the same time, with a cap on parallel calls and a time limit for each.
- [ ] C6 One failed check must not stop the others. It becomes `unchecked`, with a plain reason.
- [ ] C7 Tests: route not found, wrong route found, timeout, rate limit, and a backup that works.

**Done when:** a plan of made-up checkers gives the right statuses and a complete trace.

#### Bundle D: Plan files and ripple effect (S)
**Owns:** `src/plan/validate.ts`, `src/plan/ripple.ts`, `src/plan/file.ts`, and their tests
**Works from:** the sample plan and report. Keep the function names and inputs set in Phase 0

- [ ] D1 Validate a plan: at most 10 assumptions, unique ids, known types, sensible lengths.
- [ ] D2 Ripple: from broken assumptions, find every affected part, including indirect ones.
- [ ] D3 Handle loops, where two parts depend on each other, without getting stuck.
- [ ] D4 Read and write `factlock.json`, with a helpful message when a file is invalid.
- [ ] D5 Tests for all of the above.

**Done when:** a broken exchange rate marks "Budget" and everything that depends on it.

#### Bundle E: Plan builder page (L)
**Owns:** `app/page.tsx`, `app/components/builder/`
**Works from:** the `fields` of the placeholder checkers, the sample plan, and the stand-in plan functions

- [ ] E1 A landing area that explains FactLock in one sentence, with a "Try an example" button.
- [ ] E2 Add an assumption: choose a type, and the form shows the right fields and examples.
- [ ] E3 Set the limit in plain words, such as "at most" or "at least".
- [ ] E4 Add plan parts, and choose what each one depends on.
- [ ] E5 Edit and remove items. Keep the plan in the browser, so a refresh does not lose it.
- [ ] E6 Import and download `factlock.json`.
- [ ] E7 Works on a phone and with a keyboard only.

**Done when:** a new user can build the sample plan without help.

#### Bundle F: Results page (L)
**Owns:** `app/results/`, `app/components/results/`
**Works from:** the sample report

- [ ] F1 A summary line: "4 of 6 assumptions hold", with the time of the check.
- [ ] F2 A row for each assumption: statement, live value, limit, status and a link to the source.
- [ ] F3 A bar showing how close each number is to its limit.
- [ ] F4 The ripple effect: which plan parts are affected, and why.
- [ ] F5 A "How Produck did this" panel, showing each search, call, retry and backup.
- [ ] F6 Loading, error and "couldn't check" states, and a "Check again" button.
- [ ] F7 Status is shown with words and icons, not only colour. Works on a phone.
- [ ] F8 Show `matched` and `reason` as plain text, never as HTML. `matched` can be long.

**Done when:** all four statuses from the sample report are clear at a glance.

#### Bundle G: Web API and safety (M)
**Owns:** `app/api/check/`, `src/server/`, and their tests
**Works from:** the stand-in `runPlan` and `validatePlan`

- [ ] G1 `POST /api/check`: a plan in, a report out.
- [ ] G2 Reject oversized requests, and plans that `validatePlan` refuses, with a clear message.
- [ ] G3 Limit how often one visitor can check, to protect our Produck key.
- [ ] G4 Reuse a recent answer for an identical check for a few minutes.
- [ ] G5 Never send the key, or raw internal errors, to the browser.
- [ ] G6 Tests for good, bad, oversized and too-frequent requests.

**From the security review.** One valid plan can cause about 80 requests to Produck when all is well
(10 company checks with common names), up to 480 in theory when services keep failing, and can take
about 50 seconds. So count the requests to Produck, not only the visits, and:
- Check the size of the request before reading it as JSON (G2).
- Accept only `application/json`, and only from our own website, so other sites can't use our key.
- Set an overall limit as well as one per visitor (G3), and run identical assumptions once (G4).
- Never return or log a `RouterError` message: it can hold raw text from a service (G5).
- Plan ids can be words like `constructor`, so look things up with a `Map`, not a plain object.

**Done when:** tests pass, and the key never appears in any response.

#### Bundle H: Daily checks and badge (M)
**Owns:** `src/cli.ts`, `.github/workflows/factlock.yml`, `app/api/badge/`, and their tests
**Works from:** the stand-in `runPlan` and `readPlanFile`, and the sample report

- [ ] H1 A command: `node src/cli.ts check factlock.json` prints a readable report.
- [ ] H2 It ends with an error if something is broken, but only a warning for "couldn't check".
- [ ] H3 A GitHub workflow runs it daily, on demand, and when the plan changes.
- [ ] H4 The workflow saves a small results file. The key is stored as a GitHub secret.
- [ ] H5 A badge image: "FactLock: 6 of 6 hold", with the date of the last check.
- [ ] H6 The badge only reads results from GitHub, never from any address a visitor supplies.

**Done when:** the command, the workflow and the badge all work with the sample report.

#### Bundle I: Examples and story (M)
**Owns:** `examples/`, `README.md`, `docs/DEMO.md`, `docs/WRITEUP.md`

- [ ] I1 Three example plans, for a researcher, a developer and a small business. Use only real, public facts.
- [ ] I2 For each one, note the expected result of every assumption.
- [ ] I3 README: what it is, a picture, how to run it, and how it uses Produck.
- [ ] I4 A demo script under 3 minutes, scene by scene.
- [ ] I5 A first draft of the write-up. Mention similar projects honestly.
- [ ] I6 A list of 15 difficult inputs for Phase 3, such as typos and places that share a name.

**Done when:** someone outside the team understands FactLock from the README alone.

---

### Phase 2: Connect (one person, others on call)

- [x] 2.1 Merge the pull requests: A, B, C and D first, then G and H, then E, F and I.
- [x] 2.2 Point `runPlan` at the real engine, with the real checkers and ripple effect. Create one
      `Router` and keep it, so found routes are remembered. Give it `timeoutMs: 8000`, so that a slow
      service leaves time for a retry or a backup within the 25-second limit of each check.
- [x] 2.3 Connect the builder page to `/api/check`, and the answer to the results page.
- [x] 2.4 Run the three example plans with live data, and compare them with the expected results.
- [x] 2.5 Put the website on Vercel, with the Produck key added as a secret setting.
- [x] 2.6 Repeat 2.4 on the live website.

**Done when:** all three example plans work on the live website.

---

### Phase 3: Test and fix (three independent bundles)

Report problems as GitHub issues. The person who built that bundle fixes them.

| Bundle | Subtasks |
|---|---|
| **J. Accuracy** (M) | J1 Run the 15 difficult inputs. J2 Compare each live value with the source's own website. J3 Look for any wrong "Holds". This is the worst possible bug |
| **K. Failure** (M) | K1 Try a wrong key. K2 Simulate a slow or failed service. K3 Check that "couldn't check" always gives a reason. K4 Press "Check again" many times |
| **L. Experience** (S) | L1 Ask two people outside the team to try it (left out, 31 December). L2 Test on a phone. L3 Test keyboard use and colour contrast. L4 Fix confusing wording |

**Done when:** no wrong results are known, and nothing crashes.

---

### Phase 4: Submit (three independent bundles, then together)

| Bundle | Subtasks |
|---|---|
| **M. Video** (M) | M1 Record the demo from the script. M2 Keep it under 3 minutes. M3 Upload it, and test the link while signed out |
| **N. Repo** (S) | N1 Scan all files and history for secrets. N2 Follow the README on a clean computer. N3 Tidy unused files |
| **O. Write-up** (S) | O1 Finish the write-up. O2 Check it against the full judging criteria, once they are released. O3 Prepare every link for the form |

Then, together:

- [ ] 4.1 Make the GitHub repo public.
- [ ] 4.2 Check the website, video and repo links while signed out.
- [ ] 4.3 Submit by **6:00 PM**.
- [ ] 4.4 Keep the website and the Produck key working until results are out on 4 January.

---

### Only if time allows (after Phase 2, and only if Phase 3 is on track)

- Alerts by Discord or email. Needs those services connected in Produck.

#### Natural-language plan parsing

- Accept pasted prose in the builder and extract suggestions for the six existing checks, plan parts, and their dependencies.
- Ask for clarification when the text is ambiguous or a condition cannot be represented. Compute budget-derived exchange-rate limits in application code.
- Validate suggestions with the shared plan and checker rules. Let users edit or remove them before loading the draft into the builder.
- Discover Produck inference options first. If no free route can be verified, use an explicitly configured server-side inference provider. Existing verification still runs through Produck.
- Verify the flow with provider fixtures, the builder, and the execution engine.

## 5. Who is doing what

Write your name before you start. Pick any free bundle.

| Bundle | Size | Good for someone who likes | Owner | Status |
|---|---|---|---|---|
| Phase 0 | M | Setup | | Done |
| A. Money, software and research checks | M | APIs and data | Arshad | Done |
| B. Company, weather and distance checks | M | APIs and data | Manav | Done |
| C. The engine | L | Backend logic | Arshad | Done |
| D. Plan files and ripple effect | S | Small logic puzzles | Arshad | Done |
| E. Plan builder page | L | Frontend | Aayush | Done |
| F. Results page | L | Frontend and design | Aayush | Done |
| G. Web API and safety | M | Backend and security | Manav | Done |
| H. Daily checks and badge | M | Automation | Manav | Done |
| I. Examples and story | M | Writing and testing | Manav | Done |

**Agreed split:** Arshad takes A + C + D, Aayush takes E + F, and Manav takes B + G + H + I.

**If we fall behind,** drop work in this order: the badge (H5, H6), daily checks (rest of H), plan
file import (E6), then the ripple effect (D2, D3, F4). Never drop the six checks, the results page,
the Produck panel or the failure handling.

## 6. Main risks

| Risk | What we do |
|---|---|
| Bundles don't fit together | The contract is agreed first, and Phase 2 has its own time |
| A wrong "Holds" result | Checkers reject doubtful answers, and Bundle J looks for this |
| A service is down during judging | Retry, use a backup where we have one, else say "couldn't check" |
| Only the exchange rate has a tested backup so far | Bundles A and B add others only if they are equally trustworthy |
| OpenAlex's free daily allowance is small and shared | Reuse recent answers (Bundle G), and use saved samples in tests |
| Our Produck key gets overused | Visitor limits and reuse of recent answers (Bundle G) |
| We run out of time | No new features after Phase 2, and the drop list in section 5 |
