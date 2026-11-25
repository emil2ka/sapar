# SAPAR — BACKEND / Developer B

Read AGENTS.md and INTEGRATION.md first. B owns backend AND pure TypeScript domain logic that runs in the browser. Do not create a separate Python service. Single Next.js App Router application, pnpm, Zod, Supabase, Vitest. A owns UI/PWA.

## Ownership

B owns `src/domain/**`, `src/server/**`, `src/app/api/**`, `src/data/fixtures/**`, `public/packs/**`, `scripts/{build-pack,validate-pack}.ts`, `src/lib/{api,sync}.ts`, `supabase/migrations/**`, domain/API tests and DATA_SOURCES.md. A owns IndexedDB adapter and SW; B implements sync against agreed DB interface. Coordinate types, dependencies and shared config before changes. Never edit A's pages to make an API test pass.

## Work order

| ID | Milestone | Deliverable |
|---|---|---|
| B01 | H0–3 | Canonical Zod schemas/types, shared function/API contracts, minimal fixture |
| B02 | H3–8 | Versioned regional pack, validated directed edges, geometry, cost model |
| B03 | H8–12 | Deterministic feasible optimizer, tests, client-callable exports |
| B04 | H12–20 | Replan, event rules, diff, revision validation |
| B05 | H12–24 | Report extraction, report/event API, Supabase migration, provider fallback |
| B06 | H20–27 | Typed API client, outbox sync, idempotency, pack endpoint |
| B07 | H27–35 | Integration tests, fixture verification, demo isolation, failure paths |
| B08 | H35–42 | E2E with A, production build/deploy, measure latency/pack size |
| B09 | H42–48 | Demo rehearsal, bug fixes, buffer |

B05/B06 overlap as milestones, not simultaneous full-time tasks. Prioritize B04 and local core. Sleep/rest. P1 explanation endpoint can use templates; no generic chatbot.

## Shared domain and pack

Implement canonical SourceKind, Provenance, POI, Edge, TripInput, Stop, CostBreakdown, Plan, Expense, Trip, TravelEvent, Report, RegionPack exactly as AGENTS.md §7. Zod at boundaries. Add result/diff schemas by agreed contract extension in INTEGRATION.md. ISO UTC timestamps; KZT integer; distance meters; duration minutes; GeoJSON [longitude,latitude]. Document any additional pack metadata (overnight bases, edge IDs, geometry mapping) before A consumes it. Directed edge IDs must be stable and unique. Unknown essential price/access excludes candidate unless explicit labeled estimate. Do not use straight-line road distances.

Prepare 15–20 POIs if possible; 8–12 routable POIs acceptable cut. Include start/end and permitted overnight bases. Store geometry assets with hash/size and source attribution. Validate unique IDs, references, coordinate bounds, nonnegative costs, geometry endpoints, directed reachability. DATA_SOURCES.md records source, date, license, verification and demo assumptions. Pack endpoint returns canonical RegionPack. Demo fixture deterministic, coherent, isolated from live events.

## Optimizer

Pure TS, no React, window, fetch, database, AI, or server-only imports. Implement cost model first: fuel = distanceM/1000 * consumptionLPer100Km/100 * fuelPriceKztPerL; food per person/day; lodging per group/night; entry fees per person + fixed; transfer/other. Reserve not expense. Include return leg. Round final KZT consistently and test.

Use bounded beam search (40–80 states, ~20k expansions) or feasible insertion heuristic if behind. Enforce budget+reserve, daily time including waits, required POIs, opening windows, accessibility, confirmed closures, overnight transitions and return leg. Score only feasible routes using AGENTS.md §8 weights. Stable tie-break and deduplication. Distinguish search exhaustion from proven infeasibility. Explicit clock input for event expiry; deterministic for identical input/pack/time. Return structured failure, not fabricated plan. Test cost, return leg, impossible budget, required stop, overnight continuity, closure, unknown price, repeatability. Target <2s on dev laptop; measure.

## Replan

Freeze visited history and actual expenses; optimize remaining suffix from known current POI/day/minute. Keep required unvisited POIs unless explicitly released. Use actual spent + future unpaid cost; avoid double counting paid items. Agree MVP payment accounting with A before FE04 (e.g. restrict expenses to consumed portions, or extend paid-item metadata with tests). Replan returns proposal and baseRevision; no mutation. Accept checks revision and increments; A persists atomically. Reject no-op. Diff added/removed/reordered POIs, cost/time delta and reason codes. No feasible alternative = structured failure. GPS outside graph requires known-node selection.

## API and AI

Implement exact paths in AGENTS.md §10. JSON, Zod, error envelope `{error:{code,message,details?}}`. 400 invalid, 404 missing, 409 conflict, 429 limit, 503 provider unavailable. B owns typed client. Keep plan/replan local, no required HTTP route.

- GET `/api/packs/almaty`: optional version, RegionPack.
- POST `/api/reports/extract`: `{poiId,text}` → `{events:[candidate...]}`. Text 1–1000 chars, selected POI validated. Treat report as untrusted data. Extract only explicit observations; JSON schema, unknown null, split events, cap output, retry once. No model-generated authoritative status, coordinates, timestamps or IDs. Manual classification fallback.
- POST `/api/reports`: `{id,poiId,text,candidates,createdAt}` → `{reportId,events}`. Client UUID idempotency; validate session, candidates and POI; server assigns metadata. Same ID/same session returns existing result; mismatched payload or ownership conflict. Confirmed demo events never enter live tables.
- GET `/api/events?region=almaty&since=ISO`: `{events,serverTime}`. Sanitized non-demo events only; freshness and provenance. Define incremental merge/expiry semantics in tests.
- POST `/api/explain`: `{diff,reasonCodes,locale}` → `{text}`. Grounded explanation only; deterministic template if AI unavailable. P1.

Community defaults unverified. Confirmed closures hard-exclude; unverified caution/penalty, user can explicitly avoid. TTLs per AGENTS.md §9. No automatic official verification. Demo confirmation isolated. No claim of safety. Rate limit, timeout, bounded retry; server-only secrets. Do not log private report text unnecessarily.

## Database and sync

Supabase reports/events tables per AGENTS.md §11. UUID PK, report FK, source/status/confidence checks, indexes, RLS; raw reports private. Server-mediated writes only after session validation. If safe anonymous session ownership cannot be completed, use local/demo reports and disclose limitation; do not open privileged endpoints. No service role key in client.

Outbox sync uses A's IndexedDB adapter. UUID idempotency, exponential backoff, reconnect/focus trigger, no assumption of Background Sync. Failed validation requires user correction; retry transient network/429/503 failures. Mark synced only after server acknowledgement; merge returned events atomically with report status/outbox removal. Do not replay demo reports to live backend. Test reload, duplicate submission, transient failure, invalid payload and provider outage.

## Definition of done

B leads T01–T08/T11/T14/T15 and supports offline/E2E. Unit tests cover cost, feasibility, deterministic ranking, event expiry, replan history, revision conflicts. Integration tests cover malformed AI JSON, report ownership/idempotency, API validation, demo isolation. Run lint/typecheck/test/build. Record actual results in STATUS, no fake passing claims. Measure core latency and pack size. Local planning must remain functional with all external services unavailable.

## Start prompt for B's agent

Read AGENTS.md, BACKEND.md and INTEGRATION.md completely. Inspect git status. You are Developer B. Start B01: publish canonical schemas, agreed result types, function signatures and minimal fixture; coordinate with A before changing contracts. Implement cost tests then real optimizer. Do not edit UI or introduce mandatory network planning. Work incrementally, report changed files, tests and blockers.
