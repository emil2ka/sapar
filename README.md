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
