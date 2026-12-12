# Block Decoder handoff

What's happening on a San Francisco block right now: building permits and 311 requests on a map, with live closures, events and hearings found by Tavily, and a cited briefing written by Claude. Built for the Claude x Tavily Build Day (City Hall Decoded track).

## Status (2026-12-12, afternoon)

- **The page is React + Sistine** (glass components from `github.com/Weekendsuperhero-io/sistine`, added with the shadcn CLI) over a full-screen Leaflet map, built by Vite with the Cloudflare plugin. It replaced the hand-written HTML in the old `src/page.ts`.
- **Type-check and build pass.** `npm run typecheck`, `npm run build`.
- **Checked against live services:** DataSF (both datasets, the near-point and since-watermark queries), the Census geocoder, Nominatim, the Worker's routes in the Vite dev server, and the D1 sync: the cron handler ran against live DataSF into a local D1 until both datasets caught up, and D1 reads match the live query.
- **Checked in a browser:** the page in day and night mode, laptop and phone sizes, loading, empty, result, map focus and citation hover states, with `/api/ask` answered from a fixture made of real DataSF rows.
- **Deployed: https://agentmaestro.app** (2026-12-12, version `d456315a`). The Worker holds it as a custom domain (`routes` in `wrangler.toml`); no `workers.dev` address, no preview URLs. The zone is one of the user's (hero-platform `infrastructure/domains/agentmaestro.app`, which declares no apex record: the Worker owns it). On Workers Paid. D1 `block-decoder` (`afdbb7e6…`) is bound, its tables are applied, and the cron is filling it.
- **Worker secrets set:** `TAVILY_API_KEY`, `ANTHROPIC_API_KEY`, `DATASF_APP_TOKEN`.
- **Run live end to end (20:10 UTC):** `/api/ask?loc=16th St and Mission St` answered in 25 s with no feed errors: 22 sources, 4 happening-now items on the map, 5 key permits, permits read from D1 and 311 live while its backfill ran.

## Fixed today

| What | Why it mattered |
|---|---|
| DataSF host `data.sfgov.org` → `data.sf.gov` | The old host answers with a 301 to the new one. |
| Intersections sent to Nominatim as "A & B" | "16th St and Mission St" came back as Church & 16th, 800 m off; "16th St & Mission St" hits the corner. The first demo example uses it. |
| Basemap: OpenFreeMap vector tiles (Positron by day, Dark at night) through MapLibre under Leaflet | No key or account, no cap on views, a real dark style instead of inverted OpenStreetMap tiles. CARTO was dropped: it watermarks every keyless tile "API KEY REQUIRED" since late August 2026. Without WebGL the map falls back to OpenStreetMap raster tiles. |
| D1 serves a layer only once caught up | Before, any watermark counted as synced, so for the first hours after creating D1 (or if the cron stops) the map and Claude got a partial, months-old layer instead of the live one. Now: newest row under 5 days old for permits, 2 days for 311, else live. `/api/status` shows `caught_up`. |
| Map marker ids use the permit's `record_id` | One permit number can have several address rows, so ids collided. |
| Geocoding memoised per isolate | One answer geocodes up to a dozen addresses; Nominatim allows one request a second. |
| 311 backfill 14 days, sync batch 2000 | With Workers Paid the free plan's 100,000 D1 writes a day no longer applies, so the 311 layer now holds the 14 days the page and Claude's source label promise from the first sync, and the backfill takes 17 minutes instead of half an hour. |
| `/api/ask` rate limit: 5 new briefings a minute per visitor | The app is public; each new briefing costs 6 Tavily credits and Claude tokens. Cached answers don't count. |
| Claude model: Haiku 5.5 instead of Opus 5.5 | A briefing is about 11,000-14,000 tokens in and 1,400 out plus thinking: under half a cent on Haiku 5.5 ($0.10/$0.50 per million) against about 10 cents on Opus 5.5 ($4/$20). Haiku has no server-side refusal fallback, so `worker/claude.ts` sends `fallbacks` only to other models. `/api/ask` reports the model and tokens under `claude`; the page shows the model next to the time. |
| `@cloudflare/vite-plugin` pinned to v1 (1.72.2) | v2 (8 Dec) no longer reads `wrangler.toml` and needs the new `cf` CLI's `cloudflare.config.ts`. v1 keeps every `wrangler` command below working. Migrate later with `npx cf migrate --bundler vite`. |

## Architecture

```mermaid
flowchart LR
  page["Page (React + Sistine, dist/client)"] -->|GET /api/ask| worker[Worker]
  worker --> geo[Census / Nominatim]
  worker --> tav[Tavily search ×4 + extract]
  worker --> layers{D1 caught up?}
  layers -->|yes| d1[(D1)]
  layers -->|no| datasf[DataSF live]
  worker --> claude[Claude, JSON schema]
  cron[Cron every minute] --> sync[sync: every tick while behind, every 15 min after] --> datasf2[DataSF since watermark] --> d1
```

1. The page calls `GET /api/ask?loc=<address>&q=<optional question>`. Static assets serve the page; `run_worker_first = ["/api/*"]` sends API calls to the Worker. A cached answer returns at once; a new one first passes the per-visitor rate limit (`ASK_LIMIT`, 5 a minute by IP, else 429).
2. The Worker geocodes the address (Census, then Nominatim as a fallback).
3. In parallel it runs four Tavily searches (official city sites, live closures and events, hearings and agendas, news) and reads permits and 311 requests near the point, from D1 when caught up, otherwise from a live DataSF call.
4. Tavily extract pulls the full text of the top two official pages.
5. Claude returns structured JSON: headline, answer, steps, meetings, happening-now items (each with an address), key permits, places and caveats. Every item cites numbered sources.
6. The Worker geocodes Claude's happening-now items and places, then builds map markers, each with an `id` the page uses to focus it (`live:<i>`, `place:<i>`, `permit:<record id>`, `311:<id>`, `you`).
7. The full answer is cached for 15 minutes: KV if bound, otherwise the isolate's memory in front of the Cache API (per Cloudflare location; on agentmaestro.app, not workers.dev). Memory alone missed repeats live, because requests land on different isolates.
8. A cron trigger (every minute) syncs new permits and 311 requests from DataSF into D1: on every tick while a dataset is behind, every 15 minutes once it has caught up.

## Files

| File | What it does |
|---|---|
| `worker/index.ts` | Routes (`/api/ask`, `/api/permits`, `/api/status`), the `ask` pipeline, the D1-or-live layer choice, the `scheduled` handler |
| `worker/claude.ts` | Prompt, JSON schema and the Claude call (beta Messages API, structured output, server-side refusal fallbacks) |
| `worker/tavily.ts` | Tavily `search` and `extract` over REST |
| `worker/store.ts` | D1 sync (watermark, batch, prune), the caught-up check, and bounding-box reads |
| `worker/sources/permits.ts`, `cases311.ts` | DataSF: row mapper, live near-point query, citywide since-watermark query |
| `worker/sources/geocode.ts` | Census geocoder with Nominatim fallback, intersection rewrite, memo |
| `worker/cache.ts` | Answer cache (KV, or memory plus the Cache API) |
| `worker/env.ts` | `Env` |
| `shared/api.ts` | `AskResponse`, `Briefing`, `Source`, `MapMarker`: the contract both halves import |
| `src/App.tsx` | Layout (map behind, frosted panel, layer bar, mode toggle), request state, deep links, map insets |
| `src/components/block-map.tsx` | react-leaflet map: one pane per layer, fit to each answer, fly-to on focus, tiles by mode |
| `src/components/briefing-view.tsx` | The answer: headline, happening now, steps, meetings, on the map, where to go, caveats, sources |
| `src/components/search-form.tsx` | Address, question, examples, Decode/Stop |
| `src/components/layer-toggles.tsx` | Layer switches that are also the legend, with counts |
| `src/components/cite.tsx` | `[n]` citation links with a hover preview |
| `src/components/status-views.tsx` | Empty, loading (the pipeline's steps) and error views |
| `src/components/ui/*`, `src/lib/material.ts`, `hover-effects.ts`, `snap-popper.ts`, `src/app/globals.css` | Sistine, as the shadcn CLI wrote it. Don't edit; re-add to update |
| `src/lib/layers.ts` | Layer colours, names and order |
| `migrations/0001_init.sql` | D1 schema |
| `wrangler.toml` | The `agentmaestro.app` custom domain, assets routing, vars, the rate limit, cron, D1 and KV bindings (commented out until you create them) |
| `components.json` | shadcn config with the `@sistine` registry |

## Data sources

| Source | Endpoint | Fields used |
|---|---|---|
| DataSF building permits | `https://data.sf.gov/resource/i98e-djp9.json` (Socrata SoQL) | `record_id`, `permit_number`, `permit_type_definition`, `description`, `status`, `filed_date`, `issued_date`, `street_number`, `street_name`, `street_suffix`, `estimated_cost`, `proposed_use`, `existing_use`, `neighborhoods_analysis_boundaries`, `location` (GeoJSON point) |
| DataSF 311 cases | `https://data.sf.gov/resource/vw6y-z8j6.json` | `service_request_id`, `requested_datetime`, `service_name`, `service_subtype`, `status_description`, `address`, `lat`/`long` (`point` is now a Socrata location, `point_geom` the GeoJSON point) |
| Tavily search | `POST https://api.tavily.com/search` | `query`, `topic`, `time_range`, `include_domains`, `max_results`, `search_depth` → `results[].title/url/content/published_date` |
| Tavily extract | `POST https://api.tavily.com/extract` | `urls` → `results[].raw_content` |
| Census geocoder | `geocoding.geo.census.gov/geocoder/locations/onelineaddress` | `addressMatches[0].coordinates` |
| Nominatim (fallback) | `nominatim.openstreetmap.org/search` | `lat`, `lon`, `display_name` |
| Claude | Messages API, model from `CLAUDE_MODEL` | JSON schema output |
| Map tiles | `tiles.openfreemap.org/styles/positron` and `/dark` (MapLibre styles), or `tile.openstreetmap.org` without WebGL | |

The live near-point queries use `within_circle(location|point, lat, lon, 400)`. The sync uses `filed_date >= watermark` or `requested_datetime >= watermark`, ordered ascending. Checked live on 2026-12-12: 4,111 of the 4,259 permits created in the last 90 days have a `filed_date`; the rest (status "triage") are skipped until they get one. 311 runs at about 2,200 requests a day and its feed is about a day behind.

## D1 schema and sync

- **Tables:** `permits` (key `id` = `record_id` or the permit number), `cases311` (key `service_request_id`) and `sync_state` (`dataset`, `watermark`, `last_run`, `last_rows`, `total_runs`). There are indexes on `(lat, lon)` and on the date columns.
- **Each tick (every minute), per dataset:** skip if the last run came back short of a full batch (caught up) and ran under 15 minutes ago. Otherwise read the watermark, or use a backfill start (permits 90 days, 311 14 days), fetch up to `SYNC_BATCH` rows (2000) oldest first, upsert them in batches of 100, prune old rows (permits after 365 days, 311 after 30 days), and set the watermark to the newest timestamp seen and `last_rows` to the rows fetched. The cron log line says what each dataset did and how many D1 rows it wrote.
- **Catch-up:** measured on 2026-12-12 against live DataSF into a local D1 at 2000 rows a batch: permits 4,133 rows in 3 ticks, 311 32,159 rows in 17 ticks (each tick 1 to 7 s, mostly waiting on DataSF), so about 17 minutes after deploy. The next tick skipped both.
- **Reads:** a bounding box around the point, filtered to 400 m in code, and only once the dataset has caught up; otherwise the Worker calls DataSF live.
- **Write budget:** each synced row writes 4 D1 rows (table, primary key, two indexes; measured). The backfill writes about 145,000 once and each day after about 11,000; Paid includes 50 million a month. On the free plan (100,000 a day) this backfill would not fit: there, set `SYNC_BATCH` to 500 and the 311 backfill to 7 days (about 79,000 writes, one backfill per UTC day; past the limit D1 stops answering until 00:00 UTC and the Worker falls back to live).
- **Known gaps:** a 311 case's status is not refreshed after its first sync; a permit that gets its `filed_date` after the watermark has passed that date is never synced (DataSF's `:updated_at` would make a better watermark).

## Free vs $5 Workers Paid (this deploy runs on Paid)

| | Free | Paid ($5/month minimum) |
|---|---|---|
| CPU per request and per cron run | 10 ms | 30 s default, up to 5 min |
| Requests | 100,000/day | 10M/month included |
| D1 rows written | 100,000/day | 50M/month included |
| D1 rows read | 5M/day | 25B/month included |
| Subrequests per request | 50 | 10,000 |

Waiting on network calls doesn't count as CPU, but a sync batch and the JSON parsing can exceed 10 ms. The settings here (`SYNC_BATCH` 2000, a 14-day 311 backfill) assume Paid. Source: Cloudflare's Workers pricing and limits pages.

## Settings and secrets

- **Secrets:** `TAVILY_API_KEY`, `ANTHROPIC_API_KEY`, and optionally `DATASF_APP_TOKEN`. Locally they go in `.dev.vars`. For deploy, use `wrangler secret put`.
- **Vars:** `CLAUDE_MODEL`, `CLAUDE_EFFORT` (`low`), `CACHE_TTL_SECONDS` (900), `SYNC_BATCH` (2000).
- **Bindings:** `ASK_LIMIT` (rate limit, 5 a minute), `DB` (D1, optional) and `CACHE` (KV, optional).

## Commands

```bash
cd block-decoder && npm install
cp .dev.vars.example .dev.vars          # add keys
npm run dev                             # http://localhost:5173
npm run typecheck && npm run build

# D1 (optional, recommended)
npx wrangler d1 create block-decoder --location wnam   # paste database_id into wrangler.toml, uncomment [[d1_databases]]
npx wrangler d1 migrations apply block-decoder --local
npx wrangler d1 migrations apply block-decoder --remote

# a sync without waiting for the cron (local, with npm run dev running); repeat until caught_up
curl "http://localhost:5173/cdn-cgi/handler/scheduled?cron=*+*+*+*+*"
curl http://localhost:5173/api/status

# deploy to https://agentmaestro.app
npx wrangler login
npm run deploy                          # vite build && wrangler deploy; attaches the custom domain
npx wrangler secret put TAVILY_API_KEY  # each secret put deploys a new version at once
npx wrangler secret put ANTHROPIC_API_KEY
```

Remote first sync: once deployed, wait for the next cron, or trigger the cron from the Cloudflare dashboard (Worker → Settings → Triggers).

## Likeliest failure points

1. **Tavily parameter names** (`time_range`, `topic`). Check the "Some feeds were unavailable" line under the sources.
2. **Claude JSON** that fails to parse. Check `stop_reason`; raise `CLAUDE_EFFORT` or `max_tokens`.
3. **The custom domain.** If deploy can't attach `agentmaestro.app`, the zone isn't in the account Wrangler is signed in to (`npx wrangler whoami`), or something else already holds the apex record.
4. **Geocoding.** Census can't geocode intersections, so Nominatim covers them, and it rate-limits heavy use. Claude's happening-now addresses that don't geocode are listed with "Not on the map".
5. **DataSF field names or geometry shape.** Checked on 2026-12-12; if it breaks, check one row: `https://data.sf.gov/resource/i98e-djp9.json?$limit=1` and `.../vw6y-z8j6.json?$limit=1`, and fix the mappers in `worker/sources/*.ts`.

Any feed that fails is skipped and listed on the page; the rest still renders.

## Next data layers

- **SF Planning projects and applications:** DataSF or Planning's ArcGIS REST service. Add them as a layer and a D1 table, the same pattern as permits.
- **Supervisor districts:** a GeoJSON polygon layer from DataSF. Show which supervisor represents the block and pass it to Claude.
- **Our415:** youth and family services. Search with Tavily (`include_domains: ["our415.org"]`), extract, and let Claude return places with addresses.
- **sf.gov food resources:** Tavily extract on the sf.gov food pages, with locations geocoded into the Offices layer.
- **Business registrations:** DataSF registered business locations, for the Main Street angle.
- **Street closures:** SFMTA or DataSF temporary street closure data as a real layer, instead of relying only on Tavily.

**Pattern for a new layer:** add `worker/sources/<name>.ts` (a row mapper, a near query and a since query), add a table in a new migration, add sync and read functions in `worker/store.ts` (with a `FRESH_DAYS` entry), wire them into `ask()` in `worker/index.ts` with marker ids, add the kind to `MarkerKind` in `shared/api.ts`, and add a colour and name to `LAYERS` in `src/lib/layers.ts`.
