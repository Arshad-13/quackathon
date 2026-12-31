# Bundle L experience testing

## Scope and environment

Reviewed latest `origin/main` at `6bbfced`. It includes the builder, results flow, three Bundle I examples, and the real engine entry point. The separate design snapshot at `a5f4fb3` was also reviewed. The first review made no live Produck requests, because its computer had no provider connection. Live results from https://factlock.vercel.app were added on 31 December 2026 and are marked **Live** below.

Browser checks used headless Chrome 159.0.8154.113 through Playwright at 320×844, 390×844, 768×844, and 1440×844 CSS pixels. These desktop browser viewports do not replace physical phone or screen-reader testing.

## Results

| Scenario | Result | Observation |
| --- | --- | --- |
| Landing and navigation | Pass | At all four widths, the first Tab reached the FactLock link with a visible 2 px outline. |
| Responsive landing layout | Pass for measured overflow | Document width matched the viewport at all four widths. No browser console or page errors appeared. |
| All six check types and three examples | Pass (Live) | All three examples returned verdicts from live sources, and each matched the expected result in `examples/`. The full six-check sample plan also passed. In the first review, without a provider connection, every check said "Couldn't check" and none gave a false verdict. |
| Plan creation, editing, removing, importing, exporting, and refresh | Mostly pass | Import, export, refresh persistence and Results navigation passed on the design snapshot. Loading an example, editing, undo, import and refresh passed on the integrated site, on desktop and at phone size. Building a plan from an empty page is left for the testers below. |
| Verification and failure states | Pass | Five kinds of failed check each showed a plain message, and the earlier report was marked "Not updated" with its date. Refreshing Results did not start a new check. |
| Status, trace, threshold, ambiguity and ripple | Pass (Live) | Results showed live evidence, the Produck trace and the affected plan parts. A value close to its limit showed "At risk". |
| Keyboard and contrast | Partial | Focus was checked at all viewports. Status text contrast measured 5.53:1 to 6.15:1 on the earlier report. Complete form keyboard use, screen-reader behavior, and all theme contrast pairs remain to test. |
| Human usability | Not done | No outside participants were available. |

## Issues

No open product issue is known from this review. These were raised and settled:

| Raised in the first review | Outcome |
| --- | --- |
| Live provider verification was unavailable | Limited to the reviewing computer. All three examples pass on the live site. |
| The researcher example showed the retracted 1998 Lancet paper as "Holds" | Came from the sample engine on an earlier revision. The live engine reports it as Broken, with OpenAlex as the source. |
| The full builder pass was interrupted | Mostly covered since, on the integrated site: loading an example, editing, undo, import, refresh and failed checks. Building a plan from an empty page is still to test. |
| The home page illustration was missing in two screenshots | Most likely captured before it was drawn. On the live site it appears at 1440 and 390 pixels, with no console errors. |

### Live results, 31 December 2026

| Example | Results |
| --- | --- |
| Developer | lodash 4.17.21: Broken, 2 known vulnerabilities. is-odd: Holds, 0 known vulnerabilities. |
| Researcher | Method paper: Holds, not retracted. 1998 Lancet paper: Broken, retracted. Rain: Holds, 0 mm. |
| Small business | $1 = ₹93.54: At risk. Supplier: Holds, active. Delivery: At risk, 141.35 km. |

Live values change, so a later run can differ.

## L1–L4 status

- **L1 pending.** No two independent external testers participated. Use the checklist below.
- **L2 partial.** Four viewport widths were tested in desktop Chrome. A physical phone test remains.
- **L3 partial.** Basic keyboard focus and badge text contrast were checked. Full keyboard journeys, screen reader output, and theme contrast remain.
- **L4 reviewed.** No confusing wording was confirmed that needs a product change.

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
- Browser tested: Chrome 159, four viewport widths. Live checks were run separately on the public site.
- Screenshots of the home page at 320 and 768 pixels are in `docs/experience-testing/`.
