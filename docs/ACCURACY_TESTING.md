# Phase 3 accuracy testing

Written against `6786c12`, then rerun on 31 December 2026 with `main` at `8ab439e`, which includes accounts.

Run the acceptance matrix with `node --test test/accuracy/phase-3.test.ts`. It submits the example-plan data to the real HTTP check handler, which invokes shared plan validation, the execution engine, the registered checkers, result sanitisation and dependency propagation. Only Produck search and execute responses are simulated. Saved responses are loaded from `src/samples/api/`; controlled variants supply missing measurements, single-record company results, empty routes and the exchange-rate boundary. The clock is fixed at 2026-12-30 12:00 UTC. Cases 1–14 isolate the affected assumption and retain applicable example dependencies. Case 15 uses the complete small-business plan.

The tests assert exact provider execute counts and trace entries. Unchecked cases require a reason, no observation or source evidence, and no affected parts. Cases 3 and 9 also require zero route discovery calls.

| # | Scenario | Expected | Actual | Provider executes | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Bare Springfield | Unchecked, ask for a region or country | Unchecked with a region or country prompt | 1 geocode | Pass |
| 2 | Mistyped place | Unchecked, no substitute forecast | Unchecked with no exact match | 1 geocode, 0 forecasts | Pass |
| 3 | Rain period of 17 days | Validation rejects | Checker validation rejects before discovery; HTTP 200 report shows Unchecked and the 1–16 day requirement | 0 | Pass |
| 4 | Three days requested, two returned | Unchecked, no partial total | Unchecked with incomplete forecast reason and no actual | 1 geocode, 1 forecast | Pass |
| 5 | Three days of zero rain and showers | Holds at zero | Holds at 0 mm; evidence identifies Pune, the full local date range and Asia/Kolkata | 1 geocode, 1 forecast | Pass |
| 6 | Null daily rainfall | Unchecked | Unchecked with incomplete forecast reason and no actual | 1 geocode, 1 forecast | Pass |
| 7 | DOI URL compared with bare DOI | Identical results | Both Hold with `false` for retraction; report result and OpenAlex query are identical | 1 OpenAlex call per form | Pass |
| 8 | Different DOI in OpenAlex response | Unchecked | Unchecked with no matching DOI | 1 OpenAlex | Pass |
| 9 | Lodash `^4.17.21` | Exact-version validation rejects | Checker validation rejects before discovery; HTTP 200 report shows Unchecked and an exact-version message | 0 | Pass |
| 10 | Empty OSV, missing version in registry | Unchecked | Unchecked with a missing-version reason for `lodash 999.0.0` | 1 OSV, 1 deps.dev via Firecrawl | Pass |
| 11 | Only Caerus Infosys Limited returned | Unchecked | Unchecked with no exact legal-name match | 1 GLEIF | Pass |
| 12 | Exact ACTIVE company with LAPSED LEI | Holds, with separate LEI status in evidence | Holds with actual `ACTIVE`; evidence includes the legal name, LEI and `LAPSED` | 1 GLEIF | Pass |
| 13 | Identical uniquely resolved endpoints | Holds at zero, no route lookup | Holds at 0 km; evidence identifies Pune at both endpoints and links to geocoding | 1 geocode, 0 routes | Pass |
| 14 | Distinct endpoints with empty GraphHopper paths | Unchecked | Unchecked with no driving route; request uses the car profile and both latitude-first points | 2 geocodes, 1 route | Pass |
| 15 | Today's 95.01 INR/USD against a 95 limit | Broken; currency budget, supplier review and delivery visit affected | Broken at exactly 95.01 INR; all three parts cite only the currency assumption | 1 Frankfurter, 1 GLEIF, 2 geocodes, 1 route | Pass |

## Findings

No accuracy defect or false Holds was reproduced in this matrix. The Phase 3 input checklist accepts rejection during either plan or checker validation. Cases 3 and 9 are structurally accepted by `src/plan/validate.ts`; the engine returns their checker validation messages before discovery. Case 15 uses the precise observation to decide the verdict. Its `limitUsed` display field rounds to 1 under the existing three-decimal convention in `src/engine/judge.ts`.

J1 and the fixture-based portion of J3 were verified. J2, comparing live values by hand with the providers' own websites, is still to do.

## Live run

On 31 December 2026, about 2:50 PM IST, the inputs that don't need a made-up provider answer were also checked live through Produck, using the command-line check.

| # | Input | Live result |
| --- | --- | --- |
| 1 | Bare `Springfield` | Couldn't check, asks for a region or country |
| 2 | `Punnezz` | Couldn't check, no exact match |
| 3 | 17 days | Couldn't check, asks for 1 to 16 days |
| 7 | DOI as a link and bare | Both Hold |
| 9 | lodash `^4.17.21` | Couldn't check, asks for one exact version |
| 10 | lodash `999.0.0` | Couldn't check, npm has no such version |
| 13 | Pune to Pune | Holds at 0 km |

## Can these tests fail?

Nine deliberate bugs were put into throwaway copies of the app, such as accepting a similar company name or treating a missing package version as safe. The matching test failed for eight of them. The ninth removed one of the two guards against a short forecast. The other guard still refused it, and with both removed, test 4 failed.

## Verification

- Focused suite: 15 passed, 0 failed.
- Complete suite with accounts merged: 308 passed, 0 failed.
- `npm run typecheck` and `npm run build` passed.
