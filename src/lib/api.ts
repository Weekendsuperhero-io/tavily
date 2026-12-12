import type { ApiError, AskResponse } from "../../shared/api";

export interface AskInput {
  q: string;
  loc: string;
}

/** The query string the page and /api/ask share, so a deep link and an API call read the same. */
export function askParams({ q, loc }: AskInput): URLSearchParams {
  const p = new URLSearchParams();
  if (loc) p.set("loc", loc);
  if (q) p.set("q", q);
  return p;
}

export async function ask(input: AskInput, opts: { fresh?: boolean; signal?: AbortSignal } = {}): Promise<AskResponse> {
  const p = askParams(input);
  if (opts.fresh) p.set("fresh", "1");
  const res = await fetch(`/api/ask?${p}`, { signal: opts.signal });
  const body = (await res.json().catch(() => null)) as AskResponse | ApiError | null;
  if (!res.ok || !body || "error" in body) {
    throw new Error(body && "error" in body ? body.error : `The server answered ${res.status}.`);
  }
  return body;
}
