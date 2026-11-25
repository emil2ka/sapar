# Data sources

Every POI and edge in a region pack must be listed here with source, retrieval date, license and verification status. Unknown values stay `null`/`unknown`; demo assumptions are labeled.

## Pack `almaty` · `demo-1.1.0` (`public/packs/almaty/`)

Built by `pnpm pack:build` from [src/data/regions/almaty.catalog.ts](../src/data/regions/almaty.catalog.ts), generated 2026-11-25T12:00:38Z. Check with `pnpm pack:validate`. Status: **demo**, nothing verified on the ground.

**Real data, resolved at build time**
- **Coordinates.** Nominatim `lookup` of the OSM object named in the catalog, one batch request. For areas (lakes, canyons) this is the polygon centroid. © OpenStreetMap contributors, ODbL.
- **Car reachability.** One OSRM `table` request over all non-hiking POIs. If OSRM has to snap a POI more than 1 500 m (`MAX_SNAP_M`) to reach a road, the POI is marked `access: "unknown"`, kept for display only, and gets no edges.
- **Edges.** One OSRM `route` request per ordered pair of car-routable POIs (19 × 18 = 342), profile `driving`, `overview=simplified`, GeoJSON. Distance, duration and geometry come from the same response. Coordinates are rounded to 5 decimals. These are free-flow estimates from the best-effort public demo server (`router.project-osrm.org`, BSD-2). They do not say whether a road is open, safe, paved or passable in winter.

| POI | OSM | Snap to road | Access |
|---|---|---:|---|
| almaty | relation/2465058 | 22 m | car (base) |
| saty | way/38804464 | 68 m | car (base) |
| kegen | way/38804393 | 33 m | car (base) |
| esik | relation/2479316 | 22 m | car (base) |
| basshi | way/395100860 | 42 m | car (base) |
| qonaev | way/201668779 | 32 m | car (base) |
| charyn | way/597165208 (Valley of Castles) | 6 m | car |
| black-canyon | node/1328316042 | 82 m | car |
| moon-canyon | node/7296624787 | 37 m | car |
| kolsai-1 | way/117881869 | 756 m | car |
| kolsai-2 | way/237179072 | — | walk (catalog override, hiking only) |
| kaindy | way/60961015 | 4 371 m | transfer from `saty` (jeep), demo estimate |
| big-almaty-lake | relation/3427772 | 416 m | car |
| issyk-lake | relation/21793235 | 277 m | car |
| bartogay | relation/19802418 | 1 427 m | car |
| medeu | way/171504564 | 69 m | car |
| shymbulak | way/1254871130 | 3 467 m | transfer from `medeu` (gondola), demo estimate |
| kok-tobe | node/1826331904 | 6 m | car |
| butakovka-waterfall | node/1843570839 | 1 828 m | unknown, display-only |
| bear-waterfall | node/1843530729 | 238 m | car |
| tamgaly-tas | node/4301218678 | 25 m | car |
| singing-dune | way/395260130 | 1 192 m | car |
| aktau-mountains | node/4398750792 | 17 m | car |

"Car" means only that OSRM found a road within 1 500 m. It does not mean a regular car can actually get there. Altyn-Emel (singing-dune, aktau-mountains) needs a park permit, and its roads are unpaved. Bartogay and Singing Dune snap more than 1 km away, so the last part may be off-road.

**Demo assumptions (not facts), must be confirmed before the pitch**
- Entry fees: 1 500 KZT/person for national-park POIs, 0 for viewpoints, city sights, Bartogay, Tamgaly-Tas and Shymbulak.
- Transfers (`POI.transfer`, round trip, per person): Kaindy by jeep from Saty 5 000 KZT / 120 min; Shymbulak by gondola from Medeu 10 000 KZT / 60 min. Pure guesses to make the feature demonstrable — replace with real prices (brain/QUESTIONS.md).
- Visit durations, categories and tags.
- Overnight bases (6 towns and villages). Lodging availability is not checked.
- Infrastructure (parking, toilet, food, mobile signal) is left `null`/`unknown` everywhere. Opening hours are not set, so plans carry an `opening_hours_unknown` warning.
- Every value in `src/data/fixtures/demo-trip-input.ts`: fuel price, consumption, food and lodging.

**Sizes:** `pack.json` ≈ 150 KB, `geometry-demo-1.1.0.geojson` ≈ 300 KB, about 444 KiB in total. The target is ≤ 20 MB.

## Test fixture `src/data/fixtures/almaty-demo.ts` (`demo-0.1.0`)

A tiny 5-POI pack used only by unit tests. Its coordinates come from the same OSM objects. Its 12 edges come from one OSRM `table` request made on 2026-11-25. It has no geometry.

## Attribution

Map data © OpenStreetMap contributors, ODbL. Routing by OSRM (BSD-2). The public Nominatim/OSRM servers were used once, for offline pack preparation: about one request per second, a generic User-Agent, and responses cached in `scripts/.cache` (gitignored).
