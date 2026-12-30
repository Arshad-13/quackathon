# Phase 3 difficult inputs

Start from the linked example plan and change only the stated field or response. Use fixtures or a mocked router for provider failures and threshold boundaries. “Rejected” means either plan validation or checker validation stops the input before a provider lookup.

| # | Test | Expected behavior |
| --- | --- | --- |
| 1 | Set researcher `rain.place` to bare `Springfield` and use the [ambiguous lookup capture](../src/samples/api/place-ambiguous.json). | Couldn't check and request a region or country. |
| 2 | Use a mistyped place and the [missing place capture](../src/samples/api/place-missing.json). | Couldn't check. No forecast request for a substitute place. |
| 3 | Set `rain.days` to `17`. | Rejected. |
| 4 | Ask for three days and return only two forecast dates. | Couldn't check. No partial total. |
| 5 | Supply all requested dates with zero rainfall and zero showers. | Holds. |
| 6 | Replace one daily rainfall reading with `null`. | Couldn't check. |
| 7 | Replace `researcher.method.input.doi` with `https://doi.org/10.1038/nature14539`. | Same result as the bare DOI with the saved response. |
| 8 | Return metadata for a different DOI. | Couldn't check. |
| 9 | Set developer `lodash.input.version` to `^4.17.21`. | Rejected. The check needs an exact version. |
| 10 | Use a package and version with an empty OSV response and a registry response that shows the version is missing. | Couldn't check. |
| 11 | Return a GLEIF search containing only a similar name such as `Caerus Infosys Limited`. | Couldn't check. |
| 12 | Use one exact active Infosys Limited match whose LEI registration is lapsed. | Holds for entity status. The evidence keeps the separate LEI status. |
| 13 | Use the same uniquely resolved place for both road endpoints. | Holds with zero kilometres and no routing call. |
| 14 | Have GraphHopper return an empty paths array for the two distinct endpoints. | Couldn't check. |
| 15 | Set the business currency limit to 95 and return 95.01 INR per USD for today. | Broken. Currency budget, supplier review, and delivery visit are affected. |
