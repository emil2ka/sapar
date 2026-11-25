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
| B03 | DONE | see git log | vitest 37/37 (T01–T04, T07, T08 partial), typecheck, lint, build; planTrip ≈10 ms on demo pack (M-series laptop) | — |

## Shared decisions
- 2026-11-25: B created the Next.js scaffold (Next 16.4, React 19.3, Tailwind 4, pnpm 10, Zod 4, Vitest 5) because the repo was empty and B01 needed it. A owns package.json/config from here on; B requests dependencies here.
- 2026-11-25: Team works directly on `main` (no feature branches/PRs). Pull with rebase before every push; never force-push.

- 2026-11-25 (B, pending A review): contract extensions from INTEGRATION.md §2 implemented as `Edge.id` (`${from}__${to}`), `RegionPack.overnightBaseIds`, `RegionPack.geometryAssetUrl` (GeoJSON FeatureCollection, features keyed by `Edge.geometryId`). Types are inferred from Zod in `src/domain/schemas.ts`; import types from `@/domain/types`, contracts from `@/domain/contracts`.

- 2026-11-25 (B): optimizer API for A — `planTrip(input, pack, now)` and `planAllProfiles(input, pack, now)` from `@/domain/optimizer` (sync, pure). `planAllProfiles` returns one non-equivalent plan per profile; fewer plans is valid. Days start at 08:00 (`DAY_START_MINUTE`). `Plan.stops` contains attraction visits and overnight base stops; an overnight stop has `departureMinute = 1440 + 480` (next morning). Warnings are codes `code:id` (`demo_data`, `opening_hours_unknown`, `unverified_closure`) for the UI to translate. Plans are equivalent when they visit the same attraction set.
- 2026-11-25 (B): cost simplifications — nights = days − 1, lodging charged every night (even at the home base), transfer = 0 (non-car POIs excluded), reserve is not an expense.

## Known issues
- Demo pack is tiny (2 routable attractions), so plans include idle days; B02 adds POIs.
- Demo fixture has 4 routable POIs, no geometry yet (B02). Fees and trip cost inputs are demo assumptions (docs/DATA_SOURCES.md).

## Next checkpoint
- H3: shared scaffold, types, fixture, agreed open contracts.
