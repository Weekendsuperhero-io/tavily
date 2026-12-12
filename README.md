# Block Decoder

What's happening on your San Francisco block right now: permits overlaid with live activity. Track: **City Hall Decoded** (also covers Main Street).

Public address: **https://agentmaestro.app** (a custom domain on the Worker, on Workers Paid).

Type an address (the question is optional; blank means "what's happening on this block right now?").

One Cloudflare Worker serves the page and the API:
- **Tavily search** for live street closures, road work, events and incidents near the address (last week), plus official city sites (sf.gov, sfplanning.org, sfdbi.org, sfbos.org…), recent local news, and Board of Supervisors / Planning Commission agendas.
- **Tavily extract** pulls the full text of the top two official pages so the answer quotes real requirements.
- **DataSF building permits** (dataset `i98e-djp9`, no key) within 400 m of the address, last 12 months.
- **DataSF 311 requests** (dataset `vw6y-z8j6`, no key) within 400 m, last 14 days.
- **Claude** turns it all into a cited briefing: what's happening now (each item with an address so it goes on the map), next steps, public meetings, key permits, offices to visit.
- **The page** is React with [Sistine](https://github.com/Weekendsuperhero-io/sistine) glass components over a full-screen Leaflet map: layer switches that double as the legend, citations that preview their source on hover, and every happening-now item, key permit and office flies the map to its marker when clicked. Day and night modes.
- Results cached 15 min in Cloudflare's cache at each location (or KV, shared by every location, if you bind it). Memory alone wasn't enough: live, a repeat 20 s later landed on another isolate and paid for a new briefing.

## Run it

```bash
cd block-decoder
npm install

cp .dev.vars.example .dev.vars   # add TAVILY_API_KEY and ANTHROPIC_API_KEY (gitignored)
npm run dev                      # http://localhost:5173: the page with hot reload, the Worker in the real Workers runtime

npm run typecheck
npm run build                    # dist/client (the page) and dist/worker (the Worker)
npm run preview                  # the built app in the Workers runtime

npx wrangler login
npm run deploy                   # vite build && wrangler deploy, to https://agentmaestro.app
npx wrangler secret put TAVILY_API_KEY      # each secret put deploys a new version at once
npx wrangler secret put ANTHROPIC_API_KEY
```

### Public address and limits

`wrangler.toml` routes the Worker to `agentmaestro.app` as a **custom domain**: on deploy, Cloudflare creates the apex DNS record and its certificate, so the zone needs no record of its own (hero-platform's `infrastructure/domains/agentmaestro.app` declares none). The zone has to be in the account Wrangler deploys to. There's no `workers.dev` address and no preview URLs, so the app has one front door.

Each new briefing costs 6 Tavily credits and some Claude tokens (under half a cent on Haiku 5.5, about 10 cents on Opus 5.5), so the public API has a limit: each visitor (by IP) gets **5 new briefings a minute** (the `ASK_LIMIT` rate-limit binding). Cached answers don't count. Past the limit, `/api/ask` answers 429 and the page shows the message. Change the numbers in `[[ratelimits]]`; the period can be 10 or 60 seconds.

### Map tiles

The basemap is [OpenFreeMap](https://openfreemap.org)'s vector tiles (no key, no account, no cap on views), drawn by MapLibre GL under Leaflet's markers through `@maplibre/maplibre-gl-leaflet`: the Positron style by day, Dark at night. MapLibre (about 1 MB) loads after the page. A browser without WebGL gets OpenStreetMap's raster tiles instead, darkened with a CSS filter at night. CARTO's basemaps were dropped: they watermark keyless tiles since late August 2026.

### Store the map data in Cloudflare D1 (recommended)

A cron trigger pulls new permits and 311 requests from DataSF into D1 (every minute while it catches up, then every 15 minutes), and requests read the map layers from D1 instead of calling DataSF. Without D1, before the first sync, or while the backfill is still catching up, the Worker calls DataSF live, so this step is optional.

```bash
npx wrangler d1 create block-decoder --location wnam   # paste the database_id into wrangler.toml, uncomment the [[d1_databases]] block
npx wrangler d1 migrations apply block-decoder --local    # for npm run dev
npx wrangler d1 migrations apply block-decoder --remote   # for the deployed Worker
npm run deploy                               # deploys the every-minute cron too

# run a sync now instead of waiting for the cron (local; repeat until /api/status says caught_up):
curl "http://localhost:5173/cdn-cgi/handler/scheduled?cron=*+*+*+*+*"
curl http://localhost:5173/api/status        # watermark, rows and caught_up per dataset
```

The cron fires every minute. Each run syncs at most `SYNC_BATCH` rows per dataset (2000 in `wrangler.toml`). A dataset whose last run filled a whole batch is behind and syncs again on the next tick; once a run comes back short, it is at the head of DataSF's feed and syncs every 15 minutes (`IDLE_MINUTES` in `worker/store.ts`). The backfill covers 90 days of permits and 14 days of 311: measured on 2026-12-12, 4,133 permits in 3 ticks and 32,159 311 requests in 17 ticks, so the map runs on D1 about 17 minutes after the first deploy. A layer is read from D1 only once it has **caught up** (its newest row is under 5 days old for permits, 2 days for 311; DataSF's 311 feed runs about a day behind); until then, and whenever the cron stalls, that layer comes from DataSF live. Old rows are pruned (permits after a year, 311 after 30 days). 311 status changes after a case is first synced aren't refreshed.

**D1 writes:** each synced row writes 4 D1 rows (the table, its primary key and two indexes), so the backfill writes about 145,000 rows once and each day after about 11,000. Workers Paid includes 50 million a month. A faster cron doesn't raise the total, it writes the same rows sooner.

**On the free plan instead:** it allows 10 ms of CPU per request and per cron run, and 100,000 D1 rows written a day. Set `SYNC_BATCH` to 500 and the 311 backfill (`BACKFILL_DAYS` in `worker/store.ts`) to 7 days; that backfill writes about 79,000 rows, one backfill per UTC day. Past the daily limit D1 stops answering until 00:00 UTC and the Worker falls back to DataSF live.

Why D1 and not KV: D1 is SQLite, so the Worker can ask for "rows inside this box around the address" with an index. KV only looks up by key, so you'd have to load a whole blob and filter it in the Worker. KV stays the optional cache for full answers.

Optional, a cache shared by every Cloudflare location (the default cache is per location):
```bash
npx wrangler kv namespace create CACHE   # paste the id into wrangler.toml and uncomment the block
```

## Endpoints

- `GET /` – the page (static assets; any unknown path also gets the page, so deep links work)
- `GET /api/ask?loc=...` (optional `&q=...`) – full JSON (briefing, sources, map markers). Add `&fresh=1` to skip the cache. 429 past 5 new briefings a minute per visitor.
- `GET /api/permits?loc=...` – permits near an address (map layer only; D1 if caught up, else live)
- `GET /api/status` – D1 sync state

Deep links work: `/?loc=16th+St+and+Mission+St` runs on load.

## Settings

`wrangler.toml` `[vars]`:
- `CLAUDE_MODEL` – `claude-haiku-5-5` (under half a cent a briefing). `claude-sonnet-5-5` costs about 5 cents and `claude-opus-5-5` about 10; both also get server-side refusal fallbacks, which Haiku doesn't have. Each `/api/ask` answer reports the model and tokens under `claude`.
- `CLAUDE_EFFORT` – `low` for a snappy demo, `medium` for deeper answers
- `CACHE_TTL_SECONDS` – default 900
- `SYNC_BATCH` – rows per dataset per sync run, 2000 (500 if unset, for the free plan)

`[[ratelimits]]` `ASK_LIMIT`: new briefings per visitor, 5 a minute.

The Claude call uses server-side refusal fallbacks (`fallbacks: "default"`), so a declined request is retried on a fallback model automatically.

## Code

| Path | What it is |
|---|---|
| `worker/` | The Worker: routes and the `ask` pipeline (`index.ts`), Claude (`claude.ts`), Tavily (`tavily.ts`), D1 (`store.ts`), DataSF and geocoding (`sources/`) |
| `shared/api.ts` | The `/api/ask` response types, used by both halves |
| `src/` | The page: `App.tsx` (layout and state), `components/` (map, briefing, search form, layer switches, citations), `lib/` |
| `src/components/ui/`, `src/lib/material.ts` … | Sistine components, added with the shadcn CLI. Add more with `npx shadcn@latest add @sistine/<name>` |
| `src/app/globals.css` | Sistine's theme (tint `carnelian`, page style `frosted`, set on `<html>` in `index.html`). Update with `npx shadcn@latest add @sistine/theme --overwrite` |

## Adding a data layer

Each source lives in `worker/sources/`; `worker/store.ts` holds the D1 sync and reads. A layer returns points; `worker/index.ts` runs it in parallel with the Tavily searches, lists it as a numbered source for Claude, and turns rows into `MapMarker`s with an `id`. On the page, add the kind to `MarkerKind` in `shared/api.ts` and a colour and name to `LAYERS` in `src/lib/layers.ts`; the layer switch, legend and map pick it up. Good next layers: DataSF business registrations, SF Planning ArcGIS zoning.

## Data notes

DataSF moved from `data.sfgov.org` to `data.sf.gov` (the old host answers with a 301). Geocoding: US Census geocoder, with OpenStreetMap Nominatim as fallback for intersections ("A and B" is sent as "A & B", which Nominatim reads correctly). Map tiles: OpenFreeMap vector tiles, or OpenStreetMap raster tiles without WebGL. If DataSF field names differ from what `worker/sources/permits.ts` or `worker/sources/cases311.ts` expect, check one row at `https://data.sf.gov/resource/i98e-djp9.json?$limit=1` or `https://data.sf.gov/resource/vw6y-z8j6.json?$limit=1`. A failing feed doesn't break the page; it's listed under "Some feeds were unavailable".
