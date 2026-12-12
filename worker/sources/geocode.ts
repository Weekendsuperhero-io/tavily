// Free, keyless geocoding: US Census first (public domain), OpenStreetMap Nominatim as fallback
// (handles intersections and place names; light use only, per its usage policy).
export interface GeoPoint {
  lat: number;
  lon: number;
  matched: string;
}

const UA = "block-decoder-hackathon/0.1";

function withCity(q: string): string {
  return /san francisco|\bsf\b|, ?ca\b/i.test(q) ? q : `${q}, San Francisco, CA`;
}

/** Nominatim finds intersections written "A & B" and misreads "A and B": on 2026-12-12 "16th St and Mission St"
 *  came back as Church & 16th, 800 m away, while "16th St & Mission St" hit the corner. */
function asIntersection(q: string): string {
  return q.replace(/\s+(?:and|at|&|\/|\+)\s+/i, " & ");
}

// Per-isolate memo: one answer geocodes up to a dozen addresses, and Nominatim asks for at most one request a second.
const memo = new Map<string, Promise<GeoPoint | null>>();

export function geocode(query: string): Promise<GeoPoint | null> {
  const key = query.trim().toLowerCase();
  let hit = memo.get(key);
  if (!hit) {
    hit = lookup(query);
    memo.set(key, hit);
    // Keep only hits: a miss may have been a rate limit, so the next ask tries again.
    hit.then((r) => r || memo.delete(key));
    if (memo.size > 500) memo.delete(memo.keys().next().value!);
  }
  return hit;
}

async function lookup(query: string): Promise<GeoPoint | null> {
  const q = withCity(query.trim());
  try {
    const u = new URL("https://geocoding.geo.census.gov/geocoder/locations/onelineaddress");
    u.searchParams.set("address", q);
    u.searchParams.set("benchmark", "Public_AR_Current");
    u.searchParams.set("format", "json");
    const r = await fetch(u, { headers: { "User-Agent": UA } });
    if (r.ok) {
      const d = (await r.json()) as any;
      const m = d?.result?.addressMatches?.[0];
      if (m?.coordinates) return { lat: m.coordinates.y, lon: m.coordinates.x, matched: m.matchedAddress };
    }
  } catch {
    /* fall through */
  }
  try {
    const u = new URL("https://nominatim.openstreetmap.org/search");
    u.searchParams.set("q", asIntersection(q));
    u.searchParams.set("format", "jsonv2");
    u.searchParams.set("limit", "1");
    u.searchParams.set("countrycodes", "us");
    const r = await fetch(u, { headers: { "User-Agent": UA } });
    if (r.ok) {
      const d = (await r.json()) as any[];
      if (d[0]) return { lat: Number(d[0].lat), lon: Number(d[0].lon), matched: d[0].display_name };
    }
  } catch {
    /* give up */
  }
  return null;
}
