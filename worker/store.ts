// Cloudflare D1 store for the permit and 311 layers.
// A cron trigger keeps it fresh; requests read from it and fall back to a live DataSF call.
import type { Env } from "./env";
import { permitsSince, type Permit } from "./sources/permits";
import { cases311Since, type Case311 } from "./sources/cases311";

// Rows per dataset per run (SYNC_BATCH var; wrangler.toml sets 2000 for Workers Paid, the default 500 suits the free
// plan's 10 ms of CPU). One batch per run bounds each run's work; the cron fires every minute, so a backfill takes minutes.
const batchSize = (env: Env) => Math.min(5000, Math.max(50, Number(env.SYNC_BATCH ?? "500")));
// A dataset whose last run came back short of a full batch is at the head of DataSF's feed, and syncs only this often.
// A dataset with a backlog (its last run filled a whole batch) syncs on every tick.
const IDLE_MINUTES = 15;
// 311 backfills the 14 days the page and Claude's source label promise. Its D1 writes (about 130,000) need Workers Paid;
// on the free plan (100,000 a day) use 7.
const BACKFILL_DAYS = { permits: 90, cases311: 14 };
const KEEP_DAYS = { permits: 365, cases311: 30 };
// D1 serves a layer only once the sync has caught up: its watermark (the newest row seen) is this recent. Until then
// (while the backfill runs, or if the cron stops) a read would return a partial, stale layer, so the Worker calls
// DataSF live instead. DataSF's 311 feed runs about a day behind.
const FRESH_DAYS = { permits: 5, cases311: 2 };
type Dataset = keyof typeof FRESH_DAYS;

interface SyncRow {
  dataset: Dataset;
  watermark: string | null;
  last_run: string;
  last_rows: number;
  total_runs: number;
}

/** What one dataset's cron run did: skipped (caught up and synced recently), or rows fetched from DataSF and rows written
 *  to D1 as D1 bills them (the primary key and each index add a row, so an upsert here writes 4). */
export type SyncResult = { skipped: true } | { skipped: false; fetched: number; written: number };

const daysAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 19);
const isCaughtUp = (dataset: Dataset, watermark: string | null) => Boolean(watermark && watermark >= daysAgo(FRESH_DAYS[dataset]));

export async function syncState(db: D1Database) {
  const { results } = await db.prepare("SELECT dataset, watermark, last_run, last_rows, total_runs FROM sync_state").all<SyncRow>();
  return results.map((r) => ({ ...r, caught_up: isCaughtUp(r.dataset, r.watermark) }));
}

async function getState(db: D1Database, dataset: Dataset): Promise<SyncRow | null> {
  return db.prepare("SELECT dataset, watermark, last_run, last_rows, total_runs FROM sync_state WHERE dataset = ?").bind(dataset).first<SyncRow>();
}

const caughtUp = async (db: D1Database, dataset: Dataset) => isCaughtUp(dataset, (await getState(db, dataset))?.watermark ?? null);

/** Whether this tick should sync the dataset: always while there is a backlog, otherwise every IDLE_MINUTES. */
function due(state: SyncRow | null, batch: number): boolean {
  if (!state?.watermark) return true;
  if (state.last_rows >= batch) return true;
  return Date.now() - Date.parse(state.last_run) >= IDLE_MINUTES * 60_000 - 5_000; // a little slack for cron jitter
}

/** `fetched` is the raw row count DataSF returned (before mapping drops any), so a full batch reads as a backlog. */
async function setWatermark(db: D1Database, dataset: Dataset, watermark: string, fetched: number) {
  const r = await db
    .prepare(
      `INSERT INTO sync_state (dataset, watermark, last_run, last_rows, total_runs) VALUES (?1, ?2, ?3, ?4, 1)
       ON CONFLICT(dataset) DO UPDATE SET watermark = ?2, last_run = ?3, last_rows = ?4, total_runs = total_runs + 1`,
    )
    .bind(dataset, watermark, new Date().toISOString(), fetched)
    .run();
  return r.meta.rows_written ?? 0;
}

async function writeChunks(db: D1Database, stmts: D1PreparedStatement[]) {
  let written = 0;
  for (let i = 0; i < stmts.length; i += 100) {
    for (const r of await db.batch(stmts.slice(i, i + 100))) written += r.meta.rows_written ?? 0;
  }
  return written;
}

export async function syncPermits(env: Env & { DB: D1Database }): Promise<SyncResult> {
  const db = env.DB;
  const batch = batchSize(env);
  const state = await getState(db, "permits");
  if (!due(state, batch)) return { skipped: true };
  const since = state?.watermark ?? daysAgo(BACKFILL_DAYS.permits);
  const { rows, maxSeen, fetched } = await permitsSince(since, batch, env.DATASF_APP_TOKEN);
  const ins = db.prepare(
    `INSERT OR REPLACE INTO permits (id, permit_number, type, description, status, filed_date, issued_date, address, estimated_cost, proposed_use, existing_use, neighborhood, lat, lon)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)`,
  );
  let written = await writeChunks(
    db,
    rows.map((p) =>
      ins.bind(p.id, p.permit_number, p.type, p.description, p.status, p.filed_date ?? null, p.issued_date ?? null, p.address, p.estimated_cost ?? null, p.proposed_use ?? null, p.existing_use ?? null, p.neighborhood ?? null, p.lat, p.lon),
    ),
  );
  written += (await db.prepare("DELETE FROM permits WHERE filed_date < ?").bind(daysAgo(KEEP_DAYS.permits).slice(0, 10)).run()).meta.rows_written ?? 0;
  written += await setWatermark(db, "permits", maxSeen?.slice(0, 19) ?? since, fetched);
  return { skipped: false, fetched, written };
}

export async function syncCases(env: Env & { DB: D1Database }): Promise<SyncResult> {
  const db = env.DB;
  const batch = batchSize(env);
  const state = await getState(db, "cases311");
  if (!due(state, batch)) return { skipped: true };
  const since = state?.watermark ?? daysAgo(BACKFILL_DAYS.cases311);
  const { rows, maxSeen, fetched } = await cases311Since(since, batch, env.DATASF_APP_TOKEN);
  const ins = db.prepare(
    `INSERT OR REPLACE INTO cases311 (id, opened, service, subtype, status, address, lat, lon) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
  );
  let written = await writeChunks(db, rows.map((c) => ins.bind(c.id, c.opened, c.service, c.subtype, c.status, c.address, c.lat, c.lon)));
  written += (await db.prepare("DELETE FROM cases311 WHERE opened < ?").bind(daysAgo(KEEP_DAYS.cases311).replace("T", " ").slice(0, 16)).run()).meta.rows_written ?? 0;
  written += await setWatermark(db, "cases311", maxSeen?.slice(0, 19) ?? since, fetched);
  return { skipped: false, fetched, written };
}

// ---- reads ----

function box(lat: number, lon: number, meters: number) {
  const dLat = meters / 111_320;
  const dLon = meters / (111_320 * Math.cos((lat * Math.PI) / 180));
  return [lat - dLat, lat + dLat, lon - dLon, lon + dLon];
}

function distM(aLat: number, aLon: number, bLat: number, bLon: number) {
  const r = 6_371_000, toR = Math.PI / 180;
  const x = (bLon - aLon) * toR * Math.cos(((aLat + bLat) / 2) * toR);
  const y = (bLat - aLat) * toR;
  return Math.sqrt(x * x + y * y) * r;
}

/** Returns null until the D1 copy has caught up (see FRESH_DAYS), so the caller can go live. */
export async function permitsNearFromDb(db: D1Database, lat: number, lon: number, meters = 400, limit = 40): Promise<Permit[] | null> {
  if (!(await caughtUp(db, "permits"))) return null;
  const [a, b, c, d] = box(lat, lon, meters);
  const { results } = await db
    .prepare("SELECT * FROM permits WHERE lat BETWEEN ?1 AND ?2 AND lon BETWEEN ?3 AND ?4 ORDER BY filed_date DESC LIMIT 200")
    .bind(a, b, c, d)
    .all<Permit>();
  return results.filter((p) => distM(lat, lon, p.lat, p.lon) <= meters).slice(0, limit);
}

export async function casesNearFromDb(db: D1Database, lat: number, lon: number, meters = 400, days = 14, limit = 60): Promise<Case311[] | null> {
  if (!(await caughtUp(db, "cases311"))) return null;
  const [a, b, c, d] = box(lat, lon, meters);
  const since = daysAgo(days).replace("T", " ").slice(0, 16);
  const { results } = await db
    .prepare("SELECT * FROM cases311 WHERE lat BETWEEN ?1 AND ?2 AND lon BETWEEN ?3 AND ?4 AND opened >= ?5 ORDER BY opened DESC LIMIT 300")
    .bind(a, b, c, d, since)
    .all<Case311>();
  return results.filter((x) => distM(lat, lon, x.lat, x.lon) <= meters).slice(0, limit);
}
