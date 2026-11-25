# SAPAR — Travel Beyond Connection

Offline-first PWA for planning and adapting car trips in the Almaty region. Product spec: [AGENTS.md](AGENTS.md). Roles: [FRONTEND.md](FRONTEND.md) (A), [BACKEND.md](BACKEND.md) (B), [INTEGRATION.md](INTEGRATION.md). Progress: [docs/STATUS.md](docs/STATUS.md). Project brain and task lists: [brain/README.md](brain/README.md).

## Setup

Requires Node 22+ and pnpm 10.

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## Backend (shared reports, AI extraction)

Without these values the app still works: reports stay in server memory and extraction falls back to manual classification.

1. Create a Supabase project. Put the project URL in `NEXT_PUBLIC_SUPABASE_URL` and the **service_role** key in `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` (server-only, never `NEXT_PUBLIC_`). The newer `sb_secret_…` keys are not verified yet; `pnpm backend:check` will tell.
2. Apply `supabase/migrations/` either by pasting the SQL into the dashboard SQL editor, or with the CLI: `pnpm dlx supabase link --project-ref <ref>` then `pnpm dlx supabase db push`.
3. AI: set `AI_PROVIDER` (`gemini` or `openai`), `AI_API_KEY`, `AI_MODEL`.
4. `pnpm backend:check` — inserts and deletes one demo report, checks idempotency and that demo events never reach live reads, runs one extraction. Prints statuses only, never keys.
5. Deployment: add the same variables in the host's environment settings (e.g. `vercel env add`), not in git.

## Region pack

```bash
pnpm pack:build     # rebuild public/packs/almaty from OSM + OSRM (cached in scripts/.cache)
pnpm pack:validate  # schema, hashes, geometry, connectivity
```

## Layout

- `src/domain/` — canonical types, Zod schemas, pure optimizer (B). No React, browser, network or DB imports.
- `src/data/fixtures/` — demo fixtures (B). Everything there is labeled `demo`.
- `src/app/api/`, `src/server/` — route handlers and provider adapters (B).
- `src/app/`, `src/components/` — UI and PWA (A).
