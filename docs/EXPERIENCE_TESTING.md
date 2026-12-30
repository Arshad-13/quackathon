# Bundle L experience testing

## Scope and environment

Reviewed latest `origin/main` at `6bbfced`. It includes the builder, results flow, three Bundle I examples, and the real engine entry point. The separate design snapshot at `a5f4fb3` was also reviewed. No live Produck requests were made.

Browser checks used headless Chrome 159.0.8154.113 through Playwright at 320×844, 390×844, 768×844, and 1440×844 CSS pixels. These desktop browser viewports do not replace physical phone or screen-reader testing.

## Results

| Scenario | Result | Observation |
| --- | --- | --- |
| Landing and navigation | Pass | At all four widths, the first Tab reached the FactLock link with a visible 2 px outline. |
| Responsive landing layout | Pass for measured overflow | Document width matched the viewport at all four widths. No browser console or page errors appeared. |
| All six check types and three examples | Partial | Each researcher, developer, and small-business plan was posted to the same-origin API and received HTTP 200. All checks were unchecked because live providers were unavailable. |
| Plan creation, editing, removing, importing, exporting, and refresh | Partial | Import, export, refresh persistence, and Results navigation passed on the separate design snapshot. The current integrated builder supports these controls, but its full browser pass was interrupted by a development server cache collision. |
| Verification and failure states | Partial | The prior snapshot showed empty-plan validation and a retained earlier report after a failed recheck. The current main branch recheck flow needs a complete browser pass with deterministic request interception. |
| Status, trace, threshold, ambiguity and ripple | Partial | Results expose status, evidence and plan links. API smoke showed expected-shaped downstream parts. Provider-backed boundaries and place ambiguity need a connected or deterministic router. |
| Keyboard and contrast | Partial | Focus was checked at all viewports. Status text contrast measured 5.53:1 to 6.15:1 on the earlier report. Complete form keyboard use, screen-reader behavior, and all theme contrast pairs remain to test. |
| Human usability | Not done | No outside participants were available. |

## Issues

### High · Live provider verification was unavailable

**Reproduction:** Submit any example through the builder while Produck or its provider connections are unavailable.

**Expected:** Live evidence and a verdict when providers are connected. An understandable “Couldn't check” result when a provider fails.

**Actual:** Requests returned HTTP 200 with unchecked results in this environment. The UI can show an unchecked report, but no provider accuracy claim was possible.

**Fix or follow-up:** No provider change belongs to Bundle L. Configure the Produck key and provider connections, then repeat all three examples and compare evidence with the source responses.

### High · A previous sample engine revision misrepresented the retracted-paper example

**Reproduction:** On the earlier sample-engine revision, post the researcher example and inspect assumption `screening`, DOI `10.1016/s0140-6736(97)11096-0`.

**Expected:** Its captured OpenAlex retraction evidence evaluates as Broken, or the result clearly says it is sample data.

**Actual:** The stand-in selected a result by assumption type and showed Holds. Latest main has since replaced the stand-in with the real engine.

**Fix or follow-up:** Latest main addresses the sample-mode issue. Confirm with the live engine and captured retracted-paper fixture after providers are connected.

### Medium · Full builder regression pass remains incomplete

**Reproduction:** On the integrated site, add an assumption, edit it, remove and undo, add a plan part and dependency, import an example, refresh, export, then check and recheck with a failed request.

**Expected:** Each action preserves valid data, explains validation failures, and keeps an earlier report clearly identified if rechecking fails.

**Actual:** The separate design snapshot passed import, export, persistence and navigation. A development server cache collision interrupted the complete integrated sequence on latest main.

**Fix or follow-up:** Run the reproduction against the latest built site using isolated storage and deterministic API interception. No app change is justified from this incomplete run.

## L1–L4 status

- **L1 pending.** No two independent external testers participated. Use the checklist below.
- **L2 partial.** Four viewport widths were tested in desktop Chrome. A physical phone test remains.
- **L3 partial.** Basic keyboard focus and badge text contrast were checked. Full keyboard journeys, screen reader output, and theme contrast remain.
- **L4 reviewed.** The report flags ambiguous sample-mode wording observed on the earlier snapshot. Latest main labels sample outputs. No confusing wording issue was confirmed that warrants a product change in this branch.

## Checklist for two independent testers

Give each tester these tasks without coaching. Keep their notes and quotes attributed to them.

1. Explain the landing page in your own words, then create or import a plan with two assumptions and connect one to a plan part.
2. Edit an assumption, remove and undo one, download the plan, refresh, and confirm whether the draft persists.
3. Run a check. Explain Broken versus Couldn't check, then find the value, limit, source, timestamp and affected plan part.
4. Repeat on a phone or narrow viewport and using only the keyboard. Record the browser/device, completed tasks, blockers, and the tester's own wording.

## Verification

- Repository tests passed: 219 of 219.
- Type-check passed.
- Production build passed.
- Browser tested: Chrome 159, four viewport widths, no live provider calls.
- The earlier main results screenshot and design preview screenshot are retained under `docs/experience-testing/`.
