# SAPAR — FRONTEND / Developer A

Read `AGENTS.md` and `INTEGRATION.md` first. This is a role-specific implementation plan, not a replacement for the product specification. Team: two developers, 48 elapsed hours. A owns UI/PWA; B owns domain/backend. Both use the same Next.js repository and pnpm lockfile.

## Ownership

A may edit `src/app/**` except `src/app/api/**`, `src/components/**`, `src/stores/**`, `src/lib/{db,pack,format}.ts`, manifest, icons, service worker, styles and UI/E2E tests. B owns `src/domain/**`, `src/server/**`, API routes, data/fixtures, pack generation, `src/lib/{api,sync}.ts`, SQL and domain/API tests. Shared configuration, IndexedDB schema, contracts and dependencies require coordination. A implements the IndexedDB adapter; B consumes its agreed interface for sync. Never create a second optimizer or duplicate domain types.

## Work order

| ID | Elapsed milestone | Deliverable | Dependency |
|---|---|---|---|
| FE01 | H0–3 | App shell, design tokens, navigation, responsive layout | Shared scaffold |
| FE02 | H3–8 | Planner form, validation, fixture adapter | B01 contracts |
| FE03 | H8–12 | Results, map, select and persist trip | B02–03 |
| FE04 | H12–17 | Trip workspace, timeline, expenses | B03–04 |
| FE05 | H17–20 | Replan proposal/diff, accept/reject | B04 |
| FE06 | H20–27 | Offline pack manager, SW, IndexedDB, offline reload | B02, B06 |
| FE07 | H27–32 | Report preview, outbox status, demo controls | B05–06 |
| FE08 | H32–35 | Mobile polish, errors, accessibility | Integrated P0 |
| FE09 | H35–42 | Production E2E, deployment fixes | All P0 |
| FE10 | H42–48 | Rehearsal, backup demo, buffer | Release candidate |

Milestones are elapsed time, not continuous work shifts. Plan rest. Cut P1 before P0.

## Page requirements

- `/`: clear value proposition, CTA to `/plan`, no fabricated metrics or partner logos.
- `/plan`: start/end, date, 1–3 days, people, budget/reserve, interests, required POIs, daily time, fuel/food/lodging assumptions. Use canonical TripInput schema. Profiles economy/balanced/adventure. Show validation errors next to fields; preserve form on navigation.
- `/plan/results`: render actual feasible unique plans from core; cost, distance, driving time, stops by day, warnings, map. Fewer than three is valid. Show infeasible/search-exhausted separately. Selecting saves Trip locally and navigates to workspace.
- `/trip/[id]`: map, day timeline, current location selector, visited/skipped actions, budget, events, replan drawer. Preserve history. Show original/proposed plan, added/removed/reordered stops, cost/time deltas and reason codes. Accept only current baseRevision; reject leaves trip unchanged. Never mutate plan during preview.
- `/explore`: catalog with filters, source/freshness, access and infrastructure; unknown is not free/open/safe.
- `/offline`: pack download progress, actual bytes, version, last update, retry/delete, ready only after validation. Keep previous usable pack on failure.
- `/report`: selected POI, 1–1000 chars, AI extraction preview, manual fallback, confirm, queued/synced/failed states. Offline reports survive reload.
- `/demo`: isolated demo reset and event injection; only when demo mode enabled. Prominent simulated-data label. Invoke actual optimizer, not prewritten route output.

## Design and component architecture

Graphite #101715, surface #192420, emerald #10B981, text #F3F7F4, muted #A5B5AE, warning #F59E0B, error #EF4444. Geist/Inter/system fallback; 8px grid; 12–16px radius. Desktop map/sidebar; mobile bottom navigation and map sheet. Russian first. Use KZT integer formatting and Asia/Almaty local display. Support 360px width, keyboard focus, reduced motion, accessible labels. Every async view has loading/error/empty/offline states. Avoid decorative UI work before vertical slice.

Suggested components: PlannerForm, RouteCard, RouteMap, DayTimeline, BudgetPanel, EventBanner, ReplanDrawer, OfflinePackCard, ReportForm, SyncIndicator. Keep presentation props typed. Domain calculations stay in `src/domain`, not components. MapLibre is client-only; no window access in SSR. Draw actual geometry referenced by edges; never draw straight lines as roads. Fallback local GeoJSON without external sprites/glyphs; if WebGL unavailable, show accessible list/schematic.

## Integration and state

Import canonical types/schemas from `src/domain`. Use B's typed `src/lib/api.ts` for network operations and B's local planner/replanner for route logic. Until B publishes them, use a clearly named demo adapter in `src/components` implementing the agreed signatures from INTEGRATION.md. Fixture data comes from B; no invented second dataset. Remove temporary adapter from normal runtime once core is available. Do not introduce mandatory `/api/plan` calls.

IndexedDB stores per AGENTS.md: packs, trips, expenses, reports, outbox, events, settings. Expenses store canonical; hydrate Trip.expenses on read. Persist expense/trip updates atomically. Persist accepted plan revision atomically with revision check. Never use localStorage as primary trip database. Use React state/Zustand for transient UI only. Coordinate DB adapter signatures with B before implementation.

## Offline acceptance

Cache app shell and required route assets after first online load; version cache. Stage and hash-check pack assets before ready. Cache immutable versioned assets; do not cache sensitive POST responses. Handle quota, interrupted download, eviction, stale events, and no GPS permission. No claim of live conditions offline. Replan with downloaded graph and local core, no network. Test actual production build (`pnpm build && pnpm start`), not just dev server. Reload saved trip URL with network disabled. Test iOS installation guidance if time permits; no universal install promise.

## Definition of done

FE tasks complete only when relevant T01–T15 in AGENTS.md pass or failures are recorded. A leads T09/T10/T12/T13 and E2E with B. Test planner → select → expense → event → diff → accept → offline reload → local replan → reconnect. No secret keys in browser. Run lint/typecheck/test/build; update STATUS with actual results. If API fails, show explicit degraded state rather than silently swapping to fake live data.

## Start prompt for A's agent

Read AGENTS.md, FRONTEND.md and INTEGRATION.md completely. Inspect git status and existing code. You are Developer A. Follow FE task order, edit only A-owned files, consume shared schemas and agreed interfaces, use labeled fixtures while B works. Do not implement backend routes or a second optimizer. Start with FE01 and coordinate the contract checkpoint before FE02. Report changed files, tests and blockers after each task.
