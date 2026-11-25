# Status

States: TODO / IN_PROGRESS / BLOCKED / REVIEW / DONE. DONE requires implementation, actual checks and push.

## Frontend (A)
| ID | State | Commit | Tests | Blocker |
|---|---|---|---|---|
| FE01 | TODO | — | not run | — |

## Backend (B)
| ID | State | Commit | Tests | Blocker |
|---|---|---|---|---|
| B01 | REVIEW | see git log | vitest 12/12, typecheck, lint, build | A to review contracts at H3 |
| B02 | DONE | see git log | pack:validate OK; vitest 61/61 incl. built-pack checks; 3-day plan ≈32 ms | — |
| B04 | DONE | see git log | vitest 52/52 (T05, T06 + replan cases), typecheck, lint, build | A to confirm expense categories + Proposal.fingerprint |
| B03 | DONE | see git log | vitest 37/37 (T01–T04, T07, T08 partial), typecheck, lint, build; planTrip ≈10 ms on demo pack (M-series laptop) | — |

## Shared decisions
- 2026-11-25: B created the Next.js scaffold (Next 16.4, React 19.3, Tailwind 4, pnpm 10, Zod 4, Vitest 5) because the repo was empty and B01 needed it. A owns package.json/config from here on; B requests dependencies here.
- 2026-11-25: Team works directly on `main` (no feature branches/PRs). Pull with rebase before every push; never force-push.

- 2026-11-25 (B, pending A review): contract extensions from INTEGRATION.md §2 implemented as `Edge.id` (`${from}__${to}`), `RegionPack.overnightBaseIds`, `RegionPack.geometryAssetUrl` (GeoJSON FeatureCollection, features keyed by `Edge.geometryId`). Types are inferred from Zod in `src/domain/schemas.ts`; import types from `@/domain/types`, contracts from `@/domain/contracts`.

- 2026-11-25 (B): optimizer API for A — `planTrip(input, pack, now)` and `planAllProfiles(input, pack, now)` from `@/domain/optimizer` (sync, pure). `planAllProfiles` returns one non-equivalent plan per profile; fewer plans is valid. Days start at 08:00 (`DAY_START_MINUTE`). `Plan.stops` contains attraction visits and overnight base stops; an overnight stop has `departureMinute = 1440 + 480` (next morning). Warnings are codes `code:id` (`demo_data`, `opening_hours_unknown`, `unverified_closure`) for the UI to translate. Plans are equivalent when they visit the same attraction set.
- 2026-11-25 (B): cost simplifications — nights = days − 1, lodging charged every night (even at the home base), transfer = 0 (non-car POIs excluded), reserve is not an expense.

- 2026-11-25 (B): replan API — `planner.replan(trip, pack, events, changes, now)` / `planner.acceptProposal(trip, proposal, now)` and `createTrip(id, input, plan, now)` from `@/domain/planner`. Pass ALL known events (pack snapshot + synced) to replan. replan never mutates; reject = drop the proposal. Accept fails with `stale_revision` if the revision OR the trip fingerprint (position, visited, expenses, input) changed; recompute when events change.
- 2026-11-25 (B, pending A review): contract extensions — `Proposal.fingerprint`, `TripInput.avoidPoiIds?` (persisted on accept). Expense categories understood by the cost model: `fuel | food | lodging | fees | transfer | other` (anything else counts as `other`).
- 2026-11-25 (B): replan cost rule — elapsed part per category = max(actual expenses, planned elapsed cost); future = remaining food/lodging + fuel/fees of the new suffix. Diff cost delta = new estimate − old suffix estimate from the same position. Reason codes: `poi_closed:id`, `edge_closed:id`, `avoided:id`, `required_released:id`, `budget_changed`, `old_plan_over_budget`, `spending_above_plan`, `old_route_unavailable`, `unverified_closure:id`, `no_route_change`.
- 2026-11-25 (B): mark a POI visited (`visitedPoiIds` + stop status) before replanning from it; a planned stop the traveler is standing at but has not marked is dropped from the new plan.

- 2026-11-25 (B): region pack at `public/packs/almaty/pack.json` (RegionPack, version `demo-1.0.0`) + `geometry-demo-1.0.0.geojson` (FeatureCollection of LineStrings, `feature.id = Edge.geometryId`; sha256/bytes in `pack.assets`). Rebuild: `pnpm pack:build`; check: `pnpm pack:validate`. Interest vocabulary for the planner form: `ALMATY_INTERESTS` in `src/data/regions/almaty.catalog.ts`. POIs with `access !== "car"` are display-only (no edges).
- 2026-11-25 (B): added dev dependency `tsx` and scripts `pack:build`, `pack:validate` (A owns package.json — FYI).

## Known issues
- Ranking weights are untuned: on the built pack the 3-day economy plan does the city sights on day 1 and idles at home for two days, and no profile picks Charyn/Kolsai at 100 000 KZT (5 h drive each way). The jury demo should pass `requiredPoiIds: ["charyn"]` or we tune weights/idle-day penalty (B07).
- Fees, visit times and trip cost inputs are demo assumptions (docs/DATA_SOURCES.md).

## Next checkpoint
- H3: shared scaffold, types, fixture, agreed open contracts.
