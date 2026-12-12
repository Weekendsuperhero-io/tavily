import type { AskResponse } from "../shared/api";
import type { Env, MapMarker, Source } from "./env";
import { cacheGet, cacheKey, cachePut } from "./cache";
import { tavilyExtract, tavilySearch, type TavilyResult } from "./tavily";
import { geocode } from "./sources/geocode";
import { permitsNear, type Permit } from "./sources/permits";
import { cases311Near, type Case311 } from "./sources/cases311";
import { casesNearFromDb, permitsNearFromDb, type SyncResult, syncCases, syncPermits, syncState } from "./store";
import { synthesize } from "./claude";

const OFFICIAL = ["sf.gov", "sfgov.org", "sfplanning.org", "sfdbi.org", "sfbos.org", "sfmta.com", "sfdph.org", "businessportal.sfgov.org", "sftreasurer.org"];
const SF_CENTER = { lat: 37.7749, lon: -122.4194 };

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

async function settle<T>(p: Promise<T>, fallback: T, errors: string[], label: string): Promise<T> {
  try {
    return await p;
  } catch (e) {
    errors.push(`${label}: ${(e as Error).message}`);
    return fallback;
  }
}

/** Prefer the D1 copy; fall back to a live DataSF call when D1 isn't bound, not synced yet, or errors. */
async function layerData<T>(fromDb: (() => Promise<T[] | null>) | null, live: () => Promise<T[]>, label: string, errors: string[], used: Record<string, "d1" | "live">): Promise<T[]> {
  if (fromDb) {
    try {
      const rows = await fromDb();
      if (rows) {
        used[label] = "d1";
        return rows;
      }
    } catch (e) {
      errors.push(`${label} d1: ${(e as Error).message}`);
    }
  }
  used[label] = "live";
  return settle(live(), [] as T[], errors, `datasf ${label}`);
}

async function ask(env: Env, question: string, location: string): Promise<Omit<AskResponse, "cached">> {
  const errors: string[] = [];
  const used: Record<string, "d1" | "live"> = {};
  const db = env.DB;
  const point = location ? await settle(geocode(location), null, errors, "geocode") : null;

  const placeHint = point?.matched ?? location;
  const area = placeHint ? ` near ${placeHint}` : "";
  const empty = { results: [] as TavilyResult[] };

  const [official, news, meetings, live, permits, cases] = await Promise.all([
    settle(tavilySearch(env.TAVILY_API_KEY, `${question} San Francisco`, { include_domains: OFFICIAL, max_results: 6, search_depth: "advanced" }), empty, errors, "tavily official"),
    settle(tavilySearch(env.TAVILY_API_KEY, `San Francisco ${question}${area}`, { topic: "news", time_range: "month", max_results: 5 }), empty, errors, "tavily news"),
    settle(
      tavilySearch(env.TAVILY_API_KEY, `San Francisco Board of Supervisors OR Planning Commission hearing agenda ${question}${area}`, { time_range: "month", max_results: 5 }),
      empty,
      errors,
      "tavily meetings",
    ),
    settle(
      tavilySearch(env.TAVILY_API_KEY, `San Francisco street closure OR road work OR event OR incident${area || " today"}`, { topic: "news", time_range: "week", max_results: 6 }),
      empty,
      errors,
      "tavily live",
    ),
    point
      ? layerData<Permit>(
          db ? () => permitsNearFromDb(db, point.lat, point.lon) : null,
          () => permitsNear(point.lat, point.lon, { appToken: env.DATASF_APP_TOKEN }),
          "permits",
          errors,
          used,
        )
      : Promise.resolve([] as Permit[]),
    point
      ? layerData<Case311>(
          db ? () => casesNearFromDb(db, point.lat, point.lon) : null,
          () => cases311Near(point.lat, point.lon, { appToken: env.DATASF_APP_TOKEN }),
          "311",
          errors,
          used,
        )
      : Promise.resolve([] as Case311[]),
  ]);

  // Number every source once, de-duplicated by URL.
  const sources: Source[] = [];
  const seen = new Set<string>();
  const add = (r: TavilyResult, kind: Source["kind"]) => {
    if (!r.url || seen.has(r.url)) return;
    seen.add(r.url);
    sources.push({ id: sources.length + 1, title: r.title, url: r.url, kind, snippet: r.content?.slice(0, 700) ?? "", published: r.published_date });
  };
  official.results.forEach((r) => add(r, "official"));
  live.results.forEach((r) => add(r, "news"));
  meetings.results.forEach((r) => add(r, "meeting"));
  news.results.forEach((r) => add(r, "news"));
  if (permits.length) {
    sources.push({
      id: sources.length + 1,
      title: `DataSF building permits within 400 m of ${placeHint} (last 12 months)`,
      url: "https://data.sf.gov/d/i98e-djp9",
      kind: "data",
      snippet: `${permits.length} permit records`,
    });
  }

  if (cases.length) {
    sources.push({
      id: sources.length + 1,
      title: `DataSF 311 requests within 400 m of ${placeHint} (last 14 days)`,
      url: "https://data.sf.gov/d/vw6y-z8j6",
      kind: "data",
      snippet: `${cases.length} service requests`,
    });
  }

  // Pull full text of the top two official pages so Claude can quote real requirements.
  const top = sources.filter((s) => s.kind === "official").slice(0, 2);
  const extracted = await settle(tavilyExtract(env.TAVILY_API_KEY, top.map((s) => s.url)), [], errors, "tavily extract");
  const extracts = extracted
    .map((e) => ({ id: top.find((s) => s.url === e.url)?.id ?? 0, text: (e.raw_content ?? "").slice(0, 6000) }))
    .filter((e) => e.id);

  const { briefing, usage } = await synthesize(env, { question, location, matched: point?.matched, sources, extracts, permits, cases });

  // Build the map layer.
  const highlight = new Set(briefing.highlight_permits);
  const markers: MapMarker[] = [];
  if (point) markers.push({ id: "you", lat: point.lat, lon: point.lon, label: "Your location", detail: point.matched, kind: "you" });
  for (const p of permits) {
    markers.push({
      id: `permit:${p.id}`, // one permit number can span several addresses (rows); the record id is unique
      lat: p.lat,
      lon: p.lon,
      kind: "permit",
      highlight: highlight.has(p.permit_number),
      label: `${p.address} · ${p.status || "permit"}`,
      detail: `#${p.permit_number} · ${p.type}${p.filed_date ? ` · filed ${p.filed_date}` : ""}${p.estimated_cost ? ` · $${p.estimated_cost.toLocaleString()}` : ""}\n${p.description}`,
    });
  }
  for (const c of cases) {
    markers.push({
      id: `311:${c.id}`,
      lat: c.lat,
      lon: c.lon,
      kind: "case311",
      label: `311: ${c.service}`,
      detail: `${c.subtype ? c.subtype + " · " : ""}${c.status} · opened ${c.opened}\n${c.address}`,
    });
  }
  const byId = new Map(sources.map((s) => [s.id, s]));
  const [placePoints, livePoints] = await Promise.all([
    Promise.all(briefing.places.map((pl) => settle(geocode(pl.address), null, errors, `geocode ${pl.name}`))),
    Promise.all(briefing.happening_now.map((h) => (h.address ? settle(geocode(h.address), null, errors, `geocode ${h.title}`) : Promise.resolve(null)))),
  ]);
  briefing.places.forEach((pl, i) => {
    const g = placePoints[i];
    if (g) markers.push({ id: `place:${i}`, lat: g.lat, lon: g.lon, kind: "place", label: pl.name, detail: `${pl.address}\n${pl.why}` });
  });
  briefing.happening_now.forEach((h, i) => {
    const g = livePoints[i];
    if (!g) return;
    markers.push({
      id: `live:${i}`,
      lat: g.lat,
      lon: g.lon,
      kind: "live",
      category: h.category,
      label: h.title,
      detail: `${h.when ? h.when + " · " : ""}${h.address}\n${h.detail}`,
      url: h.source_ids.map((id) => byId.get(id)?.url).find(Boolean),
    });
  });

  return {
    question,
    location,
    center: point ?? SF_CENTER,
    briefing,
    sources,
    markers,
    permit_count: permits.length,
    case_count: cases.length,
    data_source: used,
    generated_at: new Date().toISOString(),
    errors,
    claude: usage,
  };
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);

    // The page itself is static assets (dist/client), served before the Worker runs; wrangler.toml sends only /api/* here.
    if (url.pathname === "/api/ask") {
      const location = (url.searchParams.get("loc") ?? "").slice(0, 200).trim();
      const question =
        (url.searchParams.get("q") ?? "").slice(0, 400).trim() || (location ? "What is happening on this block right now?" : "");
      if (!question) return json({ error: "Give an address with ?loc= or a question with ?q=" }, 400);
      if (!env.TAVILY_API_KEY || !env.ANTHROPIC_API_KEY) return json({ error: "Set TAVILY_API_KEY and ANTHROPIC_API_KEY secrets." }, 500);

      const key = await cacheKey("ask", question, location);
      const fresh = url.searchParams.get("fresh") === "1";
      if (!fresh) {
        const hit = await cacheGet<Omit<AskResponse, "cached">>(env, key, url.origin);
        if (hit) return json({ ...hit, cached: true });
      }
      // Only a new briefing spends Tavily and Claude credits, so only it counts against the visitor's limit.
      if (env.ASK_LIMIT) {
        const visitor = req.headers.get("cf-connecting-ip") ?? "unknown";
        const { success } = await env.ASK_LIMIT.limit({ key: visitor });
        if (!success) return json({ error: "That's 5 new briefings in a minute from your connection. Try again in a minute." }, 429);
      }
      try {
        const result = await ask(env, question, location);
        ctx.waitUntil(cachePut(env, key, result, url.origin));
        return json({ ...result, cached: false });
      } catch (e) {
        return json({ error: (e as Error).message }, 502);
      }
    }

    if (url.pathname === "/api/status") {
      if (!env.DB) return json({ d1: false, note: "No D1 binding; map layers come from live DataSF calls." });
      return json({ d1: true, sync: await syncState(env.DB) });
    }

    if (url.pathname === "/api/permits") {
      // Raw map layer: /api/permits?loc=2000 Mission St
      const loc = url.searchParams.get("loc") ?? "";
      const point = loc ? await geocode(loc) : null;
      if (!point) return json({ error: "Could not find that location." }, 404);
      const db = env.DB;
      const permits = (db ? await permitsNearFromDb(db, point.lat, point.lon) : null) ?? (await permitsNear(point.lat, point.lon, { appToken: env.DATASF_APP_TOKEN }));
      return json({ center: point, permits });
    }

    return json({ error: "Not found" }, 404);
  },

  // Cron trigger: keep the D1 copy of permits and 311 fresh.
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const db = env.DB;
    if (!db) return;
    const withDb = { ...env, DB: db };
    const say = (name: string, r: PromiseSettledResult<SyncResult>) =>
      r.status === "rejected"
        ? `${name} failed: ${String(r.reason)}`
        : r.value.skipped
          ? `${name} caught up, skipped`
          : `${name} ${r.value.fetched} fetched, ${r.value.written} D1 rows written`;
    ctx.waitUntil(
      Promise.allSettled([syncPermits(withDb), syncCases(withDb)]).then(([p, c]) => console.log(`sync: ${say("permits", p)} | ${say("311", c)}`)),
    );
  },
} satisfies ExportedHandler<Env>;
