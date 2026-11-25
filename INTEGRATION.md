# SAPAR — Integration protocol / Developer A + B

Read AGENTS.md first. This document adds coordination conventions and proposed contract extensions; it does not silently replace canonical domain fields. Both developers approve the extensions at H0–3 before implementing them. FRONTEND.md and BACKEND.md assign ownership. User instructions override docs. If docs conflict, stop affected work, agree a decision, update AGENTS.md and related docs in the same PR.

## 1. One repository, one application

A initializes Next.js, pnpm scripts, Tailwind, app shell, CI and lockfile in one scaffold PR. B reviews and merges before both branch. B then publishes the domain contracts and fixture in a small PR; A can work on shell meanwhile. Both use same Node/pnpm versions recorded in package.json/README. Do not independently scaffold two projects. Do not run two agents on the same working tree. Use separate clones or git worktrees.

```text
sapar/
  AGENTS.md
  FRONTEND.md
  BACKEND.md
  INTEGRATION.md
  docs/STATUS.md
  src/domain/       # B: canonical contracts + pure engine
  src/app/api/      # B: server routes
  src/server/       # B: provider adapters
  src/components/   # A: UI
  src/app/          # A: pages except api
  src/lib/db.ts     # A: persistence adapter
  src/lib/pack.ts   # A: pack download
  src/lib/api.ts    # B: typed network client
  src/lib/sync.ts   # B: outbox orchestration
  public/packs/     # B: data artifacts
```

A owns package.json, lockfile, tsconfig, next config and CI changes; B requests dependencies in STATUS or a dedicated PR. Shared changes require review. Never copy another developer's files wholesale or let an agent auto-resolve semantic conflicts.

## 2. Contract checkpoint (H0–3, blocking integration)

B publishes canonical types from AGENTS.md §7 and Zod schemas. A reviews field names, nullability, units and fixtures. No parallel duplicate interfaces. The following are proposed additions to close gaps in AGENTS.md; agree exact shape and update AGENTS.md before coding consumers. These are specifications, not existing exports.

```ts
// src/domain/contracts.ts — B owns, A reviews
import type { TripInput, RegionPack, Plan, Trip, TravelEvent, Report } from './types';
export type Failure = { ok: false; code: 'invalid_input' | 'infeasible' | 'search_exhausted' | 'stale_revision'; message: string; details?: unknown };
export type PlanResult = { ok: true; plans: Plan[] } | Failure;
export type ReplanChanges = { budgetKzt?: number; avoidPoiIds?: string[]; releaseRequiredPoiIds?: string[] };
export type PlanDiff = { addedPoiIds: string[]; removedPoiIds: string[]; reorderedPoiIds: string[]; costDeltaKzt: number; driveDeltaMin: number; reasonCodes: string[] };
export type Proposal = { baseRevision: number; plan: Plan; diff: PlanDiff; changes: ReplanChanges };
export type ReplanResult = { ok: true; proposal: Proposal } | Failure;
export type AcceptResult = { ok: true; trip: Trip } | Failure;
export type EventCandidate = { type: TravelEvent['type']; severity: TravelEvent['severity']; description: string; waitMinutes: number | null; priceKzt: number | null };
export type ReportPayload = { id: string; poiId: string; text: string; candidates: EventCandidate[]; createdAt: string };
export type ReportResponse = { reportId: string; events: TravelEvent[] };
export type ApiError = { error: { code: string; message: string; details?: unknown } };
export interface PlannerPort {
  planTrip(input: TripInput, pack: RegionPack, now: string): PlanResult;
  replan(trip: Trip, pack: RegionPack, events: TravelEvent[], changes: ReplanChanges, now: string): ReplanResult;
  acceptProposal(trip: Trip, proposal: Proposal, now: string): AcceptResult;
}
```

Core functions are synchronous pure TS initially; if worker needed, wrap them in an async UI adapter without changing core. `now` is ISO UTC passed explicitly; avoid hidden Date.now in deterministic calculations. To show 3 profiles A invokes planTrip for each profile and deduplicates equivalent routes, unless B publishes a shared wrapper. PlanResult can contain fewer plans. `budgetKzt` means new total trip budget, not remaining budget. UI converts remaining budget to total using actual spent. Diff cost convention: new estimated total (actual + unpaid future) minus prior comparable estimate; document calculation. Accept updates input budget/required stops along with plan; avoidances must persist if relevant. Confirm stale proposal behavior when expenses/events change: invalidate and recompute, even if plan revision unchanged; use local state version or agreed fingerprint. Acceptance must be atomic in DB.

Resolve before contract freeze: stable edge IDs (canonical Edge lacks id), overnight base metadata, geometry asset lookup, transfer costs (or exclude unsupported access), unknown-price estimates, paid expense accounting, persistence of avoidance, pack version mismatch. Suggested minimal extensions: Edge.id, RegionPack.overnightBaseIds, geometryId→asset mapping. Do not assume these already exist. Add schema/tests/fixtures and document decisions together. If no agreement, block dependent tasks rather than guessing.

## 3. Typed boundary: no HTTP for planning

| Consumer | Provider | Interface |
|---|---|---|
| Planner/results | B domain | planTrip / PlanResult |
| Trip workspace | B domain | replan / acceptProposal |
| Map | B pack | POI, Edge, geometry assets |
| Report UI | B lib/api | extractReport, submitReport |
| Events UI | B lib/api | getEvents |
| Offline manager | A lib/pack + B pack | RegionPack, assets/hash |
| Sync | B lib/sync + A lib/db | agreed persistence port |

Network methods mirror AGENTS.md §10 exactly. Proposed client exports: `getPack(version?)`, `extractReport({poiId,text})`, `submitReport(payload)`, `getEvents(since?)`, `explain({diff,reasonCodes,locale})`; all return promises of validated success payloads or throw a typed API error. Agree one error convention; no silent fallback to fake data. Server errors use envelope and status codes from AGENTS.md. No `/api/plan` dependency. Client code never imports server modules or service role keys.

### IndexedDB boundary (A implements, B reviews)

Agree concrete signatures at H0–3 for `getTrip`, `saveTrip`, `addExpense`, `acceptTripRevision`, `getPack`, `commitPack`, `enqueueReport`, `listDueOutbox`, `markRetry`, `commitReportSync`, `mergeEvents`. All asynchronous; atomic transactions for related writes. Outbox must preserve confirmed candidates or explicitly mark extraction needed; raw offline report is not auto-published without agreed confirmation policy. Proposed outbox fields: id (report UUID), payload, demo, attempts, nextAttemptAt, lastError, state. Define state transitions and retry behavior in tests. Expense store canonical; hydrate Trip.expenses. Pack ready only after hash validation. B never creates a second IndexedDB database.

## 4. Parallel development without waiting

1. B publishes minimal valid pack, TripInput, Plan, Report and event fixtures plus contract types. Fixtures explicitly demo; deterministic IDs and timestamps.
2. A builds UI against typed adapter implementing PlannerPort. Temporary mock returns labeled fixture results only in development/demo preview. It must not masquerade as algorithm output.
3. B writes unit tests and real engine using same fixtures. A consumes actual exported functions by H12. Delete or isolate mock from runtime. No component rewrite needed if signatures stable.
4. B publishes API client and report fixtures; A connects report UI and outbox. Test failures explicitly (offline, 400, 503, malformed data).
5. Both test production build and shared vertical slice at checkpoints.

## 5. Git workflow

Use `main` as integration branch, small feature branches `feat/ui-planner`, `feat/core-optimizer`, etc. No direct main commits after scaffold; no force pushes. Before work:

```bash
git status
git switch main
git pull --ff-only origin main
git switch -c feat/ui-planner # B uses feat/core-...
```

Before PR, commit only owned files, fetch latest main and merge it into your feature branch (resolve with owner if shared files conflict). Run checks:

```bash
git fetch origin
git merge origin/main
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
git push -u origin HEAD
```

Use PR review by teammate, green checks, then squash merge. Do not merge if integration tests fail. If merge conflict in contracts/schema/lockfile, stop and coordinate; never blindly accept ours/theirs. Never use reset --hard, clean -fd or force push to fix someone else's changes. Secrets in .env.local, never Git. CI runs lint/typecheck/test/build with mock provider env where needed; E2E production smoke separately if CI time limited.

## 6. Contract change protocol

Owner proposes change with reason, old/new signature, impacted consumers, migration/fixture/test updates. Other developer acknowledges. B updates canonical schemas, AGENTS.md, INTEGRATION.md, fixture and tests; A updates consumers in same coordinated PR or backward-compatible staged PRs. No breaking merge while consumer still uses old signature. Announce merge commit and both pull. If blocked, continue unrelated tasks. Record decision in STATUS.

## 7. Integration checkpoints

| Time | Required joint demo | Stop condition |
|---|---|---|
| H3 | Shared scaffold, types, fixture, agreed open contracts | No incompatible interfaces |
| H12 | Planner → real optimizer → results → saved trip | No fake routes, budget/return valid |
| H20 | Event → actual replan → diff → accept/reject | History and expenses preserved |
| H27 | Download pack → offline reload → local replan; outbox | No network dependency for core |
| H35 | Report extraction/sync, mobile flow, P0 complete | Feature freeze; cut P1 |
| H42 | Production deployment, all critical tests, backup | Only bug fixes |
| H48 | Rehearsed demo and submission | Known issues disclosed |

If checkpoint fails, both fix vertical slice before adding features. A leads UI/offline tests, B leads domain/API tests. Both run final production smoke. Keep sleep/rest and buffer.

## 8. STATUS and handoff

Create docs/STATUS.md at scaffold. Use one row per FE/B task (not competing duplicate P0 rows). To avoid conflicts, A edits FE section, B edits B section; merge shared decisions together. Example:

```md
# Status
## Frontend
| ID | State | Branch/PR | Tests | Blocker |
| FE01 | TODO | — | not run | — |
## Backend
| ID | State | Branch/PR | Tests | Blocker |
| B01 | TODO | — | not run | — |
## Shared decisions
- H0: contract extensions pending approval.
## Known issues
## Next checkpoint
```

State: TODO / IN_PROGRESS / BLOCKED / REVIEW / DONE. DONE requires implementation, actual checks and merge. At each handoff tell teammate task ID, branch/commit, changed public interfaces, run commands/results, blockers and next action. Never report tests not run as passed.

## 9. Final joint acceptance

Use AGENTS.md T01–T15. A owns offline reload, pack interruption, responsive UI; B owns cost, constraints, expiry, replan, API validation/idempotency; both own end-to-end flow and CI. Test actual browser offline mode after production build. Test provider unavailable, expired events, impossible budget, stale proposal, duplicate reports, no GPS permission, pack mismatch. No real-world safety guarantee or fake live data. Document measured latency/pack size and known limitations. These docs reduce integration risk but cannot guarantee absence of bugs; code and tests must still be implemented.

## 10. Shared agent instruction

Read AGENTS.md, INTEGRATION.md and your role file. Inspect git status and existing implementation. Work on one assigned task and owned files only. Never change shared contracts, dependencies or another developer's files without coordination. Use canonical schemas, actual optimizer, labeled fixtures and typed API. Run checks, update STATUS and report blockers. Do not claim a feature works until tested. If contract mismatch occurs, stop affected task and propose a coordinated fix.
