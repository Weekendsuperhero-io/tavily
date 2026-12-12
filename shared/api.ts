// The /api/ask contract, shared by the Worker (worker/) and the page (src/). Types only: nothing here runs.

/** One numbered source Claude can cite and the page can link to. */
export interface Source {
  id: number;
  title: string;
  url: string;
  kind: "official" | "news" | "meeting" | "data";
  snippet: string;
  published?: string;
}

export type MarkerKind = "you" | "live" | "permit" | "case311" | "place";

/** A point the map can plot. `id` ties it to the briefing: `live:<i>` is happening_now[i], `place:<i>` is places[i],
 *  `permit:<record id>` is one address row of a permit (one permit number can have several), `311:<id>` a service request, `you` the asked-about location. */
export interface MapMarker {
  id: string;
  lat: number;
  lon: number;
  label: string;
  detail?: string;
  kind: MarkerKind;
  category?: string;
  url?: string;
  highlight?: boolean;
}

export type HappeningCategory = "closure" | "event" | "construction" | "safety" | "meeting" | "transit" | "news";

export interface Briefing {
  headline: string;
  answer: string;
  steps: { title: string; detail: string; who: string; source_ids: number[] }[];
  meetings: { body: string; date: string; topic: string; why_it_matters: string; source_ids: number[] }[];
  nearby_activity: string;
  happening_now: { title: string; when: string; address: string; category: HappeningCategory; detail: string; source_ids: number[] }[];
  highlight_permits: string[];
  places: { name: string; address: string; why: string }[];
  caveats: string;
}

export interface AskResponse {
  question: string;
  location: string;
  center: { lat: number; lon: number; matched?: string };
  briefing: Briefing;
  sources: Source[];
  markers: MapMarker[];
  permit_count: number;
  case_count: number;
  /** Where each map layer came from: "d1" (synced copy) or "live" (DataSF called during the request). */
  data_source: Record<string, "d1" | "live">;
  generated_at: string;
  /** Feeds that failed; the rest of the answer still stands. */
  errors: string[];
  /** The model that wrote the briefing and its tokens, which is what the briefing cost. */
  claude: ClaudeUsage;
  cached: boolean;
}

export interface ClaudeUsage {
  model: string;
  input_tokens: number;
  output_tokens: number;
}

export interface ApiError {
  error: string;
}
