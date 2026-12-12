// DataSF building permits (Socrata dataset i98e-djp9), no key needed.
// An optional DATASF_APP_TOKEN raises rate limits.
export interface Permit {
  id: string;
  permit_number: string;
  type: string;
  description: string;
  status: string;
  filed_date?: string;
  issued_date?: string;
  address: string;
  estimated_cost?: number;
  proposed_use?: string;
  existing_use?: string;
  neighborhood?: string;
  lat: number;
  lon: number;
}

const URL_BASE = "https://data.sf.gov/resource/i98e-djp9.json";

function pickLatLon(row: any): [number, number] | null {
  const loc = row.location;
  if (loc?.coordinates?.length === 2) return [Number(loc.coordinates[1]), Number(loc.coordinates[0])];
  if (loc?.latitude && loc?.longitude) return [Number(loc.latitude), Number(loc.longitude)];
  return null;
}

export function mapPermitRow(row: any): Permit | null {
  const ll = pickLatLon(row);
  if (!ll || !row.permit_number) return null;
  return {
    id: String(row.record_id ?? row.permit_number),
    permit_number: String(row.permit_number),
    type: row.permit_type_definition ?? row.permit_type ?? "",
    description: String(row.description ?? "").slice(0, 300),
    status: row.status ?? "",
    filed_date: row.filed_date?.slice(0, 10),
    issued_date: row.issued_date?.slice(0, 10),
    address: [row.street_number, row.street_name, row.street_suffix].filter(Boolean).join(" "),
    estimated_cost: row.estimated_cost ? Number(row.estimated_cost) : undefined,
    proposed_use: row.proposed_use,
    existing_use: row.existing_use,
    neighborhood: row.neighborhoods_analysis_boundaries,
    lat: ll[0],
    lon: ll[1],
  };
}

async function query(params: Record<string, string>, appToken?: string): Promise<any[]> {
  const u = new URL(URL_BASE);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const headers: Record<string, string> = { Accept: "application/json" };
  if (appToken) headers["X-App-Token"] = appToken;
  const r = await fetch(u, { headers });
  if (!r.ok) throw new Error(`DataSF permits ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return (await r.json()) as any[];
}

/** Live call: permits near a point. */
export async function permitsNear(
  lat: number,
  lon: number,
  opts: { radiusMeters?: number; sinceDays?: number; limit?: number; appToken?: string } = {},
): Promise<Permit[]> {
  const since = new Date(Date.now() - (opts.sinceDays ?? 365) * 864e5).toISOString().slice(0, 10);
  const rows = await query(
    {
      $where: `within_circle(location, ${lat}, ${lon}, ${opts.radiusMeters ?? 400}) AND filed_date > '${since}'`,
      $order: "filed_date DESC",
      $limit: String(opts.limit ?? 40),
    },
    opts.appToken,
  );
  return rows.map(mapPermitRow).filter((p): p is Permit => p !== null);
}

/** Sync call: citywide permits filed on or after a timestamp, oldest first, so a watermark can advance. */
export async function permitsSince(sinceIso: string, limit: number, appToken?: string): Promise<{ rows: Permit[]; maxSeen?: string; fetched: number }> {
  const rows = await query(
    { $where: `filed_date >= '${sinceIso}' AND location IS NOT NULL`, $order: "filed_date ASC", $limit: String(limit) },
    appToken,
  );
  return { rows: rows.map(mapPermitRow).filter((p): p is Permit => p !== null), maxSeen: rows.at(-1)?.filed_date, fetched: rows.length };
}
