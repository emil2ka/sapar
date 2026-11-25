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
| N10 | IN_PROGRESS | see git log | CI workflow (lint, typecheck, test, pack:validate, build on Node 24); fast-check engine invariants: 60 random trips (42 planned, 18 infeasible) + determinism | APK build in Actions waits for Emil's android/ (E1a); offline Playwright + /lab waits for UI |
| N9 | DONE | see git log | pack:validate OK (demo-1.1.0); vitest 130/130 (n9-transfer.test.ts) | real transfer prices unknown |
| N8 | DONE (optimizer part; slack/plan B/daylight shipped in C0) | see git log | vitest 108/108 (n8-night.test.ts), typecheck, lint, build | — |
| N2 | DONE (except #3 → n4-n5-client session) | see git log | vitest 104/104 (n2-fixes.test.ts), typecheck, lint, build | — |
| B05 | DONE | see git log | vitest 79/79 (18 API integration), typecheck, lint, build; prod-server smoke of all 4 routes | Supabase project + AI key not provisioned (memory store / manual classification until then) |
| B02 | DONE | see git log | pack:validate OK; vitest 61/61 incl. built-pack checks; 3-day plan ≈32 ms | — |
| B04 | DONE | see git log | vitest 52/52 (T05, T06 + replan cases), typecheck, lint, build | A to confirm expense categories + Proposal.fingerprint |
| N7 | DONE | see git log | vitest relay 18/18 (fast-check: join commutative/associative/idempotent, merge idempotent + meeting order irrelevant); full suite 122/122 (after rebase on N2), typecheck, lint, build green | — |
| N4 | DONE | see git log | vitest 190/190: SaparDb contract on fake-indexeddb 22, worker engine 4 (fake Worker, crash fallback), pack download 14 (hash/size mismatch, dropped connection, abort, 404, bad geometry → old pack kept); prod build: real module Worker plans (`kind: worker`) in browser; lint, typecheck, build | — |
| N1-ports | DONE | see git log | vitest: db contract 21 + engine 4 (memory impl), typecheck, lint, build | — |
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

- 2026-11-25 (B): region pack at `public/packs/almaty/pack.json` (RegionPack, version `demo-1.1.0`) + `geometry-demo-1.1.0.geojson` (FeatureCollection of LineStrings, `feature.id = Edge.geometryId`; sha256/bytes in `pack.assets`). Rebuild: `pnpm pack:build`; check: `pnpm pack:validate`. Interest vocabulary for the planner form: `ALMATY_INTERESTS` in `src/data/regions/almaty.catalog.ts`. POIs with `access !== "car"` are display-only (no edges).
- 2026-11-25 (B): added dev dependency `tsx` and scripts `pack:build`, `pack:validate` (A owns package.json — FYI).

- 2026-11-25 (B): API live — `POST /api/reports/extract`, `POST /api/reports`, `GET /api/events?region=almaty&since=`, `POST /api/explain` (contracts in `@/domain/contracts`). Errors use `{error:{code,message,details?}}`; extraction returns 503 `provider_unavailable` / `extraction_failed` → UI offers manual classification. Anonymous session = HttpOnly cookie `sapar_sid` (Path=/api). Reports: client UUID is the idempotency key (same session+payload → 200 with the stored result, otherwise 409). Events from reports: `unverified`, `community`, confidence 0.4, TTL per AGENTS.md §9. Paging: pass the last `serverTime` as `since`; the server overlaps 60 s, so merge by event id.
- 2026-11-25 (B, pending A review): `ReportPayload.demo?` — demo reports are stored but their events never appear in `GET /api/events`. `explainDiff()` in `@/domain/explain` is pure, so the trip page can explain a diff offline without calling the API.
- 2026-11-25 (B): storage — with `NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` reports go to Supabase via the `submit_report` RPC (migration in `supabase/migrations/`); without them an in-memory store is used (per instance, lost on restart; response header `X-Sapar-Store: memory`). AI: `AI_PROVIDER=gemini|openai`, `AI_API_KEY`, `AI_MODEL`; nothing is called without all three.

- 2026-11-25 (A, pending B review): project brain in `brain/` (idea, plan, decisions, knowledge, tasks for both). Proposals: APK via Capacitor, fine-tuned Gemma 3 270M, QR relay, storage/sync ownership moves to B, session header instead of cookie. B: please mark each row in `brain/DECISIONS.md`. Five core issues found by A are in `brain/KNOWLEDGE.md`.

- 2026-11-25 (B, C0 extension): `Expense.covers` — `{fromDay,toDay}` for prepaid food days / lodging nights, `{liters}` for fuel bought; replan counts prepaid units once and turns unburned liters into a fuel credit. New warnings `wait_reported`, `price_reported`, `over_daily_limit`, `over_budget`; new reason code `emergency_route_home` (late on the last day or past today's limit → shortest road home instead of infeasible). Optimizer rejects a POI that cannot fit into any single day with a readable reason; idle days cost `IDLE_DAY_PENALTY` = 0.1 score each.
- 2026-11-25 (B, N7): relay API in `@/domain/relay` for E7 — `createDeviceKeyPair()` (ECDSA P-256, private key non-extractable; store the CryptoKeyPair in IndexedDB), `exportPublicKey`, `signEvent(event, polarity, pair)`, `verifySignedEvent`, `encodeRelay(events) → frames`, `createRelayDecoder()` (`push(frame) → {received,total,done}`, `result()`), `mergeRelay(local, incoming, now)` / `verifyAndMergeRelay`, `evidenceFromRelay`, `relayToTravelEvents(signed, now)` (one unverified TravelEvent per id, confidence = fuseTrust). Frames `SPR1|msgId|i/n|crc32|data`, i 1-based, 240 data chars → ≤ 271 B per frame = QR version 12, ECC M. Deviation: the G-Set key is (event.id, publicKey), not event.id alone, so several devices signing one event survive as independent evidence. Relay carries only `unverified` events from `community`/`demo`; anything else is dropped. Measured (M-series, Node 26, Russian descriptions, raw canonical JSON 3 110 B / 12 437 B): 5 events 1 191 B compressed / 7 frames with 1 key, 1 411 B / 8 frames with 4 keys; 20 events 2 770 B / 16 frames (1 key), 2 984 B / 17 frames (4 keys); encode ≤ 5 ms, decode+verify ≤ 2.2 ms.

- 2026-11-25 (B): night driving — `TripInput.nightDriving` defaults to `avoid` (`DEFAULT_NIGHT_DRIVING`): legs ending after sunset at their destination cost 0.15 score per hour; `forbid` rejects them; `allow` only warns. Plans carry `night_driving:<day>` warnings. `DEMO_TRIP_INPUT` pins `allow` because unit tests assert routes that end after a December sunset.
- 2026-11-25 (B): **C0 ports ready** for A. Storage: `import type { SaparDb } from "@/lib/db"`, `createMemoryDb()` now (IndexedDB `createIndexedDb()` follows in N4 with the same contract). Engine: `createDirectEngine()` from `@/lib/engine` → `EnginePort` (all promises: `planAllProfiles`, `planTrip`, `replan`, `acceptProposal`, `computeContingencies`, `computeSlack`); Worker version follows. Rules: expense store is canonical (`addExpense`/`removeExpense`, `getTrip` hydrates); `saveTrip` only at the current revision; new revisions via `acceptTripRevision(tripId, expectedRevision, nextTrip, { expectedFingerprint: proposal.fingerprint })`; outbox states `draft → queued → sending → needs_confirmation → synced | failed` (`src/lib/outbox.ts`); pass `[...pack.events, ...await db.listEvents(now)]` to replan.

- 2026-11-25 (B): transfers — POIs with `access: "transfer"` + `POI.transfer {fromPoiId, priceKzt per person round trip, durationMin round trip}` are visited from their transfer point (Kaindy ← Saty jeep, Shymbulak ← Medeu gondola). The car stays at `fromPoiId`; the stop's arrival/departure are at the POI; `cost.transfer` is charged; plans carry `transfer_estimate:<poi>`. No road edges/geometry for transfer legs — the map should draw them as a dashed "трансфер" line. Pack bumped to `demo-1.1.0` (geometry file renamed). A required POI whose cheapest round trip already breaks the budget now fails `infeasible` with the amount, not `search_exhausted`.
- 2026-11-25 (B): **N4 ready** for A. `getDb()` from `@/lib/idb` → IndexedDB (Dexie, schema v1, DB name `sapar`), in-memory fallback when IndexedDB is missing/blocked (check `db.kind`). `createWorkerEngine()` from `@/lib/engine` → planning in a Web Worker, falls back to direct when Worker is unavailable or crashes (`engine.kind`). `downloadPack("almaty", { db, onProgress, signal })` from `@/lib/pack` → `{ok, pack, updated}` or `{ok:false, code}`; `loadPack(db, id)`, `loadPackGeometry(db, id)` (GeoJSON for the map), `storageInfo()`, `requestPersistentStorage()`. `DeviceKeyRecord` is now `{ publicKey, keyPair: CryptoKeyPair, createdAt }` to match `createDeviceKeyPair()` in relay.

## Known issues
- Rate limiting is in-memory per instance (demo-grade, not abuse protection).
- Supabase adapter is tested against a mocked PostgREST only; the migration has not been applied to a real project yet.
- No corroboration yet: repeated reports do not raise confidence; official confirmation is not implemented (seeded/admin only per spec).
- Ranking weights are untuned: on the built pack the 3-day economy plan does the city sights on day 1 and idles at home for two days, and no profile picks Charyn/Kolsai at 100 000 KZT (5 h drive each way). The jury demo should pass `requiredPoiIds: ["charyn"]` or we tune weights/idle-day penalty (B07).
- Fees, visit times and trip cost inputs are demo assumptions (docs/DATA_SOURCES.md).

## Next checkpoint
- H3: shared scaffold, types, fixture, agreed open contracts.
