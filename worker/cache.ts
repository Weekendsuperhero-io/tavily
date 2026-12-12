import type { Env } from "./env";

// The answer cache. With a KV namespace bound it is KV (shared by every location). Without one it is this isolate's memory
// in front of Cloudflare's cache in the data center that served the request (the Cache API): a busy Worker runs many
// isolates, so memory alone missed most repeats. The Cache API is a no-op on workers.dev; agentmaestro.app is a custom domain.
const memory = new Map<string, { expires: number; value: string }>();

export async function cacheKey(...parts: string[]): Promise<string> {
  const data = new TextEncoder().encode(parts.map((p) => p.trim().toLowerCase()).join("|"));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return "v1:" + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

// A Cache API entry is keyed by a URL; the site's own origin keeps it in the site's zone. /api/* always reaches the Worker
// first and nothing outside it reads this path, so these entries are never served to a browser directly.
const edgeUrl = (origin: string, key: string) => new URL(`/api/__cache/${encodeURIComponent(key)}`, origin).toString();

export async function cacheGet<T>(env: Env, key: string, origin: string): Promise<T | null> {
  if (env.CACHE) {
    const v = await env.CACHE.get(key);
    return v ? (JSON.parse(v) as T) : null;
  }
  const hit = memory.get(key);
  if (hit && hit.expires > Date.now()) return JSON.parse(hit.value) as T;
  const edge = await caches.default.match(edgeUrl(origin, key));
  return edge ? ((await edge.json()) as T) : null;
}

export async function cachePut(env: Env, key: string, value: unknown, origin: string): Promise<void> {
  const ttl = Math.max(60, Number(env.CACHE_TTL_SECONDS ?? "900"));
  const s = JSON.stringify(value);
  if (env.CACHE) {
    await env.CACHE.put(key, s, { expirationTtl: ttl });
    return;
  }
  memory.set(key, { expires: Date.now() + ttl * 1000, value: s });
  await caches.default.put(
    edgeUrl(origin, key),
    new Response(s, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": `max-age=${ttl}` } }),
  );
}
