export type { MapMarker, Source } from "../shared/api";

export interface Env {
  TAVILY_API_KEY: string;
  ANTHROPIC_API_KEY: string;
  DATASF_APP_TOKEN?: string;
  CLAUDE_MODEL?: string;
  CLAUDE_EFFORT?: string;
  CACHE_TTL_SECONDS?: string;
  CACHE?: KVNamespace;
  DB?: D1Database;
  SYNC_BATCH?: string;
  /** New (uncached) briefings per visitor; wrangler.toml [[ratelimits]]. */
  ASK_LIMIT?: RateLimit;
}
