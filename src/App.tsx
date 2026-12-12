import { useTheme } from "next-themes";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AskResponse, MarkerKind } from "../shared/api";
import { BlockMap, type MapFocus, type MapInsets } from "@/components/block-map";
import { BriefingView } from "@/components/briefing-view";
import { LayerToggles } from "@/components/layer-toggles";
import { SearchForm } from "@/components/search-form";
import { EmptyView, ErrorView, LoadingView } from "@/components/status-views";
import { Card } from "@/components/ui/card";
import { ModeToggle } from "@/components/ui/mode-toggle";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { TooltipProvider } from "@/components/ui/tooltip";
import { type AskInput, ask, askParams } from "@/lib/api";
import { LAYERS } from "@/lib/layers";

type State = { status: "idle" } | { status: "loading" } | { status: "done"; data: AskResponse } | { status: "error"; message: string };

const PANEL_W = 440; // md:w-[440px] below
const MOBILE_PANEL = 0.58; // max-md:h-[58dvh] below

/** What the floating panel and the layer bar cover, so the map fits and focuses in the space left over. */
function useInsets(): MapInsets {
  const read = (): MapInsets =>
    window.matchMedia("(min-width: 768px)").matches
      ? { topLeft: [12 + PANEL_W + 28, 64], bottomRight: [28, 28] }
      : { topLeft: [16, 96], bottomRight: [16, Math.round(window.innerHeight * MOBILE_PANEL) + 20] };
  const [insets, setInsets] = useState(read);
  useEffect(() => {
    const on = () => setInsets(read());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return insets;
}

function Logo() {
  return (
    <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden="true">
      <rect width="32" height="32" rx="8" className="fill-primary/15" />
      <path d="M8 9h7v7H8zM17 9h7v7h-7zM8 18h7v7H8z" className="fill-primary" />
      <circle cx="20.5" cy="21.5" r="3.5" fill="#ff5c7a" />
    </svg>
  );
}

export default function App() {
  const initial = new URLSearchParams(window.location.search);
  const [input, setInput] = useState<AskInput>({ q: initial.get("q") ?? "", loc: initial.get("loc") ?? "" });
  const [state, setState] = useState<State>({ status: "idle" });
  const [last, setLast] = useState<AskResponse | null>(null);
  const [visible, setVisible] = useState<Set<MarkerKind>>(() => new Set(LAYERS.map((l) => l.kind)));
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const controller = useRef<AbortController | null>(null);
  const results = useRef<HTMLDivElement>(null);
  const insets = useInsets();
  const { resolvedTheme } = useTheme();

  const run = useCallback(async (v: AskInput, fresh = false) => {
    controller.current?.abort();
    const c = new AbortController();
    controller.current = c;
    setState({ status: "loading" });
    setFocus(null);
    const qs = askParams(v).toString();
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
    try {
      const data = await ask(v, { fresh, signal: c.signal });
      setState({ status: "done", data });
      setLast(data);
      requestAnimationFrame(() => results.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
    } catch (e) {
      if (c.signal.aborted) return;
      setState({ status: "error", message: (e as Error).message });
    }
  }, []);

  const stop = () => {
    controller.current?.abort();
    setState(last ? { status: "done", data: last } : { status: "idle" });
  };

  // A deep link (/?loc=…&q=…) runs on load. The ref keeps StrictMode's double mount from asking twice.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (input.q || input.loc) run(input);
  }, [input, run]);

  const onFocus = (id: string) => {
    const kind = last?.markers.find((m) => m.id === id)?.kind;
    if (kind && !visible.has(kind)) setVisible(new Set([...visible, kind]));
    setFocus((f) => ({ id, nonce: (f?.nonce ?? 0) + 1 }));
  };

  const markers = last?.markers ?? [];

  return (
    <TooltipProvider delayDuration={300}>
      <div className="relative h-dvh w-full overflow-hidden">
        {/* `isolate` keeps Leaflet's pane z-indexes (400–1000) inside the map, under the panel and its popovers. */}
        <div className="absolute inset-0 isolate z-0">
          <BlockMap markers={markers} visible={visible} focus={focus} insets={insets} dark={resolvedTheme !== "light"} />
        </div>

        <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex items-start justify-end gap-2 md:top-3 md:right-3 md:left-[468px]">
          {markers.length > 0 && (
            <div className="pointer-events-auto min-w-0">
              <LayerToggles markers={markers} visible={visible} onChange={setVisible} />
            </div>
          )}
          <div className="pointer-events-auto">
            <ModeToggle />
          </div>
        </div>

        <aside className="absolute z-10 flex max-md:inset-x-2 max-md:bottom-2 max-md:h-[58dvh] md:top-3 md:bottom-3 md:left-3 md:w-[440px]">
          <Card diffuse className="min-h-0 w-full gap-0 overflow-hidden py-0">
            <header className="flex items-center gap-3 px-5 pt-4 pb-3">
              <Logo />
              <div className="min-w-0">
                <div className="font-semibold text-lg leading-tight tracking-tight">
                  Block <span className="text-primary">Decoder</span>
                </div>
                <div className="truncate text-muted-foreground text-xs">What's happening on your San Francisco block right now</div>
              </div>
            </header>
            <ScrollArea variant="default" className="min-h-0 flex-1">
              <div className="grid gap-5 px-5 pt-1 pb-6">
                <SearchForm value={input} onChange={setInput} onSubmit={(v) => run(v)} onStop={stop} loading={state.status === "loading"} />
                <Separator />
                <div ref={results} className="scroll-mt-2">
                  {state.status === "idle" && <EmptyView />}
                  {state.status === "loading" && <LoadingView />}
                  {state.status === "error" && <ErrorView message={state.message} />}
                  {state.status === "done" && <BriefingView data={state.data} onFocus={onFocus} onRefresh={() => run(input, true)} />}
                </div>
              </div>
            </ScrollArea>
            <footer className="truncate border-t px-5 py-2 text-[11px] text-muted-foreground">
              Search by Tavily · Briefing by Claude · Data from DataSF · On Cloudflare
            </footer>
          </Card>
        </aside>
      </div>
    </TooltipProvider>
  );
}
