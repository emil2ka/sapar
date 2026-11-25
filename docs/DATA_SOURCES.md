# Data sources

Every POI and edge in a region pack must be listed here with source, retrieval date, license and verification status. Unknown values stay `null`/`unknown`; demo assumptions are labeled.

## Pack `almaty` · `demo-0.1.0` (`src/data/fixtures/almaty-demo.ts`)

Retrieved 2026-11-25. Status: **demo**, not verified on the ground.

| POI id | Coordinates source | License | Verified | Notes |
|---|---|---|---|---|
| `almaty` | OSM relation/2465058 (Nominatim) | ODbL | no | Admin-boundary centroid used as start/end node |
| `charyn` | OSM way/597165208 «Қорғандар алқабы» (Valley of Castles) | ODbL | no | Chosen over the reserve centroid (way/22722438) because it is the visitor area; OSRM snaps 6 m from road |
| `kolsai-1` | OSM way/117881869 «Көлсай №1» (Overpass) | ODbL | no | OSRM snaps 754 m from the lake centroid |
| `kaindy` | OSM way/60961015 «Қайыңды» | ODbL | no | **Display-only.** OSRM snaps 4.4 km away, so car access is not confirmed; no edges |
| `saty` | OSM way/38804464 (village) | ODbL | no | Overnight base |

**Edges.** All 12 directed edges between `almaty`, `charyn`, `kolsai-1` and `saty` come from one OSRM `table` request (`router.project-osrm.org`, profile `driving`, annotations distance+duration). These are free-flow car estimates from a best-effort public server. They are not a guarantee that a road is open, safe or passable in winter. Raw response saved during retrieval; values copied verbatim (distance rounded to m, duration to s, then to minutes).

**Demo assumptions (not facts):** entry fees (1 500 KZT/person for Charyn and Kolsai), visit durations, infrastructure flags, overnight bases, and every value in `demo-trip-input.ts` (fuel price, consumption, food, lodging). Must be replaced or confirmed from official park pages before the pitch.

**Not yet built (B02):** edge geometry asset (`geometryAssetUrl` is `null`), more POIs (target 15–20), opening hours.

## Attribution

Map data © OpenStreetMap contributors, ODbL. Routing by OSRM (BSD-2), public demo server used only for one-off pack preparation.
