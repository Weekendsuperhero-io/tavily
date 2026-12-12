// Thin client for the Tavily REST API (https://docs.tavily.com).
const BASE = "https://api.tavily.com";

export interface TavilyResult {
  title: string;
  url: string;
  content: string;
  score?: number;
  published_date?: string;
}

export interface TavilySearchOptions {
  topic?: "general" | "news";
  search_depth?: "basic" | "advanced";
  max_results?: number;
  time_range?: "day" | "week" | "month" | "year";
  include_domains?: string[];
  include_answer?: boolean;
}

export async function tavilySearch(
  apiKey: string,
  query: string,
  opts: TavilySearchOptions = {},
): Promise<{ answer?: string; results: TavilyResult[] }> {
  const res = await fetch(`${BASE}/search`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ query, max_results: 5, search_depth: "basic", ...opts }),
  });
  if (!res.ok) throw new Error(`Tavily search ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { answer?: string; results?: TavilyResult[] };
  return { answer: data.answer, results: data.results ?? [] };
}

export async function tavilyExtract(
  apiKey: string,
  urls: string[],
): Promise<{ url: string; raw_content: string }[]> {
  if (!urls.length) return [];
  const res = await fetch(`${BASE}/extract`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ urls, extract_depth: "basic" }),
  });
  if (!res.ok) throw new Error(`Tavily extract ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { results?: { url: string; raw_content: string }[] };
  return data.results ?? [];
}
