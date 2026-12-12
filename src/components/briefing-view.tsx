import { ArrowClockwise, ArrowSquareOut, Crosshair, Warning } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import type { AskResponse, MapMarker, Source } from "../../shared/api";
import { Cites, host } from "@/components/cite";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CATEGORY_LABEL, KEY_PERMIT_COLOR, layerColor } from "@/lib/layers";
import { cn } from "@/lib/utils";

interface Props {
  data: AskResponse;
  onFocus: (markerId: string) => void;
  onRefresh: () => void;
}

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="grid gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-semibold text-[11px] text-muted-foreground uppercase tracking-[0.08em]">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A row that flies the map to its marker when it has one, and is plain text when it doesn't (an address that didn't geocode). */
function MapRow({ marker, onFocus, children, className }: { marker?: MapMarker; onFocus: Props["onFocus"]; children: ReactNode; className?: string }) {
  const base = cn("group/row -mx-2 grid gap-1 rounded-lg px-2 py-1.5 text-left", className);
  if (!marker) return <div className={base}>{children}</div>;
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={(e) => {
        // A citation inside the row opens its source; it shouldn't also move the map.
        if ((e.target as HTMLElement).closest("a")) return;
        onFocus(marker.id);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onFocus(marker.id);
        }
      }}
      className={cn(base, "cursor-pointer transition-colors hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring")}
      aria-label={`Show ${marker.label} on the map`}
    >
      {children}
    </div>
  );
}

const Dot = ({ color }: { color: string }) => <span className="mt-1.5 size-2.5 shrink-0 rounded-full ring-1 ring-black/20" style={{ background: color }} />;

/** "claude-haiku-5-5" → "Claude Haiku 5.5"; any other id is shown as it is. */
const modelName = (id: string) =>
  id.replace(/^claude-([a-z]+)-(\d+)(?:-(\d+))?$/, (_, family: string, major: string, minor?: string) =>
    `Claude ${family[0].toUpperCase()}${family.slice(1)} ${major}${minor ? `.${minor}` : ""}`,
  );

export function BriefingView({ data, onFocus, onRefresh }: Props) {
  const b = data.briefing;
  const sources = new Map<number, Source>(data.sources.map((s) => [s.id, s]));
  const markers = new Map(data.markers.map((m) => [m.id, m]));
  const fromD1 = Object.values(data.data_source).includes("d1");
  const time = new Date(data.generated_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const keyPermits = data.markers.filter((m) => m.kind === "permit" && m.highlight);

  return (
    <article className="grid gap-6">
      <header className="grid gap-3">
        {data.center.matched && (
          <div className="flex items-center gap-1.5 text-muted-foreground text-xs">
            <Crosshair className="size-3.5 shrink-0" style={{ color: layerColor("you") }} />
            <span className="truncate">{data.center.matched}</span>
          </div>
        )}
        <h1 className="text-pretty font-semibold text-xl leading-snug tracking-tight">{b.headline}</h1>
        <div className="grid gap-2.5 text-[14.5px] leading-relaxed">
          {b.answer
            .split(/\n\s*\n/)
            .filter(Boolean)
            .map((p) => (
              <p key={p.slice(0, 40)}>{p}</p>
            ))}
        </div>
        <div className="flex items-center gap-2 text-muted-foreground text-xs">
          <span>
            {data.cached ? "Cached answer from " : "Updated "}
            {time}
            {data.claude && ` · ${modelName(data.claude.model)}`}
          </span>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-xs" onClick={onRefresh} aria-label="Ask again, skipping the cache">
                <ArrowClockwise />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Ask again, skipping the 15-minute cache</TooltipContent>
          </Tooltip>
        </div>
      </header>

      {b.happening_now.length > 0 && (
        <>
          <Separator />
          <Section title="Happening now">
            <div className="grid gap-1">
              {b.happening_now.map((h, i) => {
                const marker = markers.get(`live:${i}`);
                return (
                  <MapRow key={`${h.title}-${i}`} marker={marker} onFocus={onFocus}>
                    <div className="flex items-start gap-2.5">
                      <Dot color={layerColor("live")} />
                      <div className="grid min-w-0 gap-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <Badge variant="secondary" className="font-medium">
                            {CATEGORY_LABEL[h.category] ?? h.category}
                          </Badge>
                          <span className="font-medium leading-snug">
                            {h.title}
                            <Cites ids={h.source_ids} sources={sources} />
                          </span>
                        </div>
                        {(h.when || h.address) && <div className="text-muted-foreground text-xs">{[h.when, h.address].filter(Boolean).join(" · ")}</div>}
                        <p className="text-sm leading-relaxed">{h.detail}</p>
                        {!marker && h.address && <div className="text-muted-foreground text-xs italic">Not on the map: the address couldn't be placed.</div>}
                      </div>
                    </div>
                  </MapRow>
                );
              })}
            </div>
          </Section>
        </>
      )}

      {b.steps.length > 0 && (
        <>
          <Separator />
          <Section title="What to do">
            <ol className="grid gap-3.5">
              {b.steps.map((s, i) => (
                <li key={`${s.title}-${i}`} className="flex gap-3">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/15 font-semibold text-primary text-xs tabular-nums">{i + 1}</span>
                  <div className="grid gap-1">
                    <div className="font-medium leading-snug">
                      {s.title}
                      <Cites ids={s.source_ids} sources={sources} />
                    </div>
                    <p className="text-sm leading-relaxed">{s.detail}</p>
                    {s.who && <div className="text-muted-foreground text-xs">{s.who}</div>}
                  </div>
                </li>
              ))}
            </ol>
          </Section>
        </>
      )}

      {b.meetings.length > 0 && (
        <>
          <Separator />
          <Section title="Public meetings">
            <div className="grid gap-3">
              {b.meetings.map((m, i) => (
                <div key={`${m.body}-${i}`} className="grid gap-1 border-l-2 pl-3" style={{ borderColor: KEY_PERMIT_COLOR }}>
                  <div className="font-medium leading-snug">
                    {m.body}
                    {m.date && <span className="font-normal text-muted-foreground"> · {m.date}</span>}
                    <Cites ids={m.source_ids} sources={sources} />
                  </div>
                  <p className="text-sm leading-relaxed">{m.topic}</p>
                  <div className="text-muted-foreground text-xs">{m.why_it_matters}</div>
                </div>
              ))}
            </div>
          </Section>
        </>
      )}

      <Separator />
      <Section
        title="On the map"
        aside={
          <span className="text-muted-foreground text-xs tabular-nums">
            {data.permit_count} permits · {data.case_count} recent 311
          </span>
        }
      >
        <p className="text-sm leading-relaxed">{b.nearby_activity}</p>
        {keyPermits.length > 0 && (
          <div className="grid gap-0.5">
            <div className="text-muted-foreground text-xs">Key permits</div>
            {keyPermits.map((m) => (
              <MapRow key={m.id} marker={m} onFocus={onFocus}>
                <div className="flex items-start gap-2.5">
                  <Dot color={KEY_PERMIT_COLOR} />
                  <div className="grid min-w-0 gap-0.5">
                    <div className="font-medium text-sm leading-snug">{m.label}</div>
                    <div className="line-clamp-2 text-muted-foreground text-xs">{m.detail}</div>
                  </div>
                </div>
              </MapRow>
            ))}
          </div>
        )}
        <div className="text-muted-foreground text-xs">
          {fromD1 ? "Permits and 311 from DataSF, synced to Cloudflare D1 every 15 minutes." : "Permits and 311 fetched live from DataSF."}
        </div>
      </Section>

      {b.places.length > 0 && (
        <>
          <Separator />
          <Section title="Where to go">
            <div className="grid gap-1">
              {b.places.map((p, i) => (
                <MapRow key={`${p.name}-${i}`} marker={markers.get(`place:${i}`)} onFocus={onFocus}>
                  <div className="flex items-start gap-2.5">
                    <Dot color={layerColor("place")} />
                    <div className="grid gap-0.5">
                      <div className="font-medium text-sm leading-snug">{p.name}</div>
                      <div className="text-muted-foreground text-xs">{p.address}</div>
                      <p className="text-sm leading-relaxed">{p.why}</p>
                    </div>
                  </div>
                </MapRow>
              ))}
            </div>
          </Section>
        </>
      )}

      {b.caveats && (
        <Alert variant="warning">
          <Warning weight="bold" />
          <AlertTitle>Check before you rely on it</AlertTitle>
          <AlertDescription>{b.caveats}</AlertDescription>
        </Alert>
      )}

      <Separator />
      <Section title="Sources" aside={<span className="text-muted-foreground text-xs tabular-nums">{data.sources.length}</span>}>
        <ol className="grid gap-2">
          {data.sources.map((s) => (
            <li key={s.id} className="flex items-start gap-2 text-sm">
              <span className="w-6 shrink-0 pt-px text-right text-muted-foreground text-xs tabular-nums">[{s.id}]</span>
              <div className="grid min-w-0 gap-0.5">
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="group/src inline-flex items-start gap-1 font-medium leading-snug hover:underline">
                  <span className="line-clamp-2">{s.title}</span>
                  <ArrowSquareOut className="mt-0.5 size-3.5 shrink-0 opacity-50 group-hover/src:opacity-100" />
                </a>
                <div className="flex items-center gap-1.5 text-muted-foreground text-xs">
                  <Badge variant="secondary" className="px-1.5 py-0 font-medium text-[10.5px] capitalize">
                    {s.kind}
                  </Badge>
                  <span className="truncate">{s.kind === "data" ? s.snippet : host(s.url)}</span>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </Section>

      {data.errors.length > 0 && (
        <details className="text-muted-foreground text-xs">
          <summary className="cursor-pointer select-none">Some feeds were unavailable ({data.errors.length})</summary>
          <ul className="mt-2 grid list-disc gap-1 pl-4">
            {data.errors.map((e) => (
              <li key={e} className="break-words">
                {e}
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}
