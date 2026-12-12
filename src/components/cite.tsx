import type { Source } from "../../shared/api";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** Claude's numbered citations, as superscript links that preview their source on hover. */
export function Cites({ ids, sources }: { ids: number[]; sources: ReadonlyMap<number, Source> }) {
  const cited = ids.map((id) => sources.get(id)).filter((s): s is Source => Boolean(s));
  if (!cited.length) return null;
  return (
    <span className="ml-1 inline-flex gap-0.5 align-super text-[10.5px] leading-none">
      {cited.map((s) => (
        <HoverCard key={s.id} openDelay={150} closeDelay={80}>
          <HoverCardTrigger asChild>
            <a
              href={s.url}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-sm px-0.5 font-semibold text-primary tabular-nums hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            >
              [{s.id}]
            </a>
          </HoverCardTrigger>
          <HoverCardContent className="w-80 text-sm" side="top">
            <div className="text-muted-foreground text-xs">
              {s.kind === "data" ? "DataSF" : host(s.url)}
              {s.published ? ` · ${s.published.slice(0, 16)}` : ""}
            </div>
            <div className="mt-1 font-medium leading-snug">{s.title}</div>
            {s.snippet && <p className="mt-1.5 line-clamp-4 text-muted-foreground text-xs leading-relaxed">{s.snippet}</p>}
          </HoverCardContent>
        </HoverCard>
      ))}
    </span>
  );
}

export { host };
