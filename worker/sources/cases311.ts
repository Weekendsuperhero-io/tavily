// DataSF 311 cases (Socrata dataset vw6y-z8j6), no key needed.
export interface Case311 {
  id: string;
  opened: string;
  service: string;
  subtype: string;
  status: string;
  address: string;
  lat: number;
  lon: number;
}

const URL_BASE = "https://data.sf.gov/resource/vw6y-z8j6.json";

function pickLatLon(row: any): [number, number] | null {
  const p = row.point;
  if (p?.coordinates?.length === 2) return [Number(p.coordinates[1]), Number(p.coordinates[0])];
  if (row.lat && row.long) return [Number(row.lat), Number(row.long)];
  if (p?.latitude && p?.longitude) return [Number(p.latitude), Number(p.longitude)];
  return null;
}

export function mapCaseRow(row: any): Case311 | null {
  const ll = pickLatLon(row);
  if (!ll || !row.service_request_id || !ll[0]) return null;
  return {
    id: String(row.service_request_id),
    opened: String(row.requested_datetime ?? "").slice(0, 16).replace("T", " "),
    service: row.service_name ?? "",
    subtype: row.service_subtype ?? "",
    status: row.status_description ?? "",
    address: row.address ?? "",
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
  if (!r.ok) throw new Error(`DataSF 311 ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return (await r.json()) as any[];
}

/** Live call: 311 cases near a point. */
export async function cases311Near(
  lat: number,
  lon: number,
  opts: { radiusMeters?: number; sinceDays?: number; limit?: number; appToken?: string } = {},
): Promise<Case311[]> {
  const since = new Date(Date.now() - (opts.sinceDays ?? 14) * 864e5).toISOString().slice(0, 19);
  const rows = await query(
    {
      $where: `within_circle(point, ${lat}, ${lon}, ${opts.radiusMeters ?? 400}) AND requested_datetime > '${since}'`,
      $order: "requested_datetime DESC",
      $limit: String(opts.limit ?? 60),
    },
    opts.appToken,
  );
  return rows.map(mapCaseRow).filter((c): c is Case311 => c !== null);
}

/** Sync call: citywide cases opened on or after a timestamp, oldest first. */
export async function cases311Since(sinceIso: string, limit: number, appToken?: string): Promise<{ rows: Case311[]; maxSeen?: string; fetched: number }> {
  const rows = await query(
    { $where: `requested_datetime >= '${sinceIso}' AND point IS NOT NULL`, $order: "requested_datetime ASC", $limit: String(limit) },
    appToken,
  );
  return { rows: rows.map(mapCaseRow).filter((c): c is Case311 => c !== null), maxSeen: rows.at(-1)?.requested_datetime, fetched: rows.length };
}
