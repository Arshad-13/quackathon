# Example plans

The people and decisions in these plans are illustrative. The inputs refer to public papers, packages, places, currencies, and companies. The expected results use the repository's captured evidence where it answers the same question. The last column shows one live run on 31 December 2026, about 1 AM IST. Live values can change.

## Researcher · Pune research visit

[Open plan](researcher.json)

| ID | Expected result | Evidence | Live, 31 Dec 2026 |
| --- | --- | --- | --- |
| `method` | Holds | The [OpenAlex capture for Deep learning](../src/samples/api/paper-ok.json) reports no retraction flag. | Holds |
| `screening` | Broken | The [OpenAlex capture for the 1998 Lancet paper](../src/samples/api/paper-retracted.json) reports that it was retracted. This row is a screening example. | Broken (retracted) |
| `rain` | Holds below 9 mm. At risk from 9 through 10 mm. Broken above 10 mm. Couldn't check if the requested forecast is incomplete. | The old [weather capture](../src/samples/api/weather.json) contains total precipitation. The current check requires rain and showers for the three local dates at run time. | Holds (0 mm) |

The captured retraction would affect the reference shortlist and research briefing. The outdoor site visit depends only on rainfall.

## Developer · Dependency release review

[Open plan](developer.json)

| ID | Expected result | Evidence | Live, 31 Dec 2026 |
| --- | --- | --- | --- |
| `lodash` | Broken | The [OSV capture for lodash 4.17.21](../src/samples/api/package-vulnerable.json) includes known advisories. | Broken (2 known vulnerabilities) |
| `is-odd` | Holds with zero known advisories if the registry confirms the pinned version | The [OSV capture for is-odd 3.0.1](../src/samples/api/package-no-vulnerabilities.json) is empty. The current checker also needs usable package existence evidence to interpret that response as zero. | Holds (0) |

A broken dependency check affects dependency review and then release approval. Advisory coverage can change.

## Small business · Supplier and delivery planning

[Open plan](small-business.json)

| ID | Expected result | Evidence | Live, 31 Dec 2026 |
| --- | --- | --- | --- |
| `currency` | At risk at the captured rate | The [Frankfurter capture](../src/samples/api/exchange-rate.json) reports 93.5 INR per USD on 30 December 2026, about 98% of the plan's 95 INR limit. | At risk (93.51 INR per USD, limit 95) |
| `supplier` | Holds if GLEIF confirms a unique exact match and active entity status | The [GLEIF capture](../src/samples/api/company-active.json) includes an active Infosys Limited record. The exact-name search must establish uniqueness before issuing a verdict. | Holds (Infosys Limited is ACTIVE) |
| `delivery` | At risk at the captured distance | The [GraphHopper capture](../src/samples/api/road-distance.json) reports about 141.675 km, just over 94% of the 150 km limit. Rerouting using resolved coordinates can change the distance. | At risk (141.35 km, limit 150) |

A broken currency check affects the budget, supplier review, and delivery visit in that order. The supplier assumption is a sample due-diligence check and implies no commercial relationship.
