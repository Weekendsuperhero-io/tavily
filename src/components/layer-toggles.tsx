import type { MapMarker, MarkerKind } from "../../shared/api";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { KEY_PERMIT_COLOR, LAYERS } from "@/lib/layers";

interface Props {
  markers: MapMarker[];
  visible: ReadonlySet<MarkerKind>;
  onChange: (next: Set<MarkerKind>) => void;
}

/** The map's layer switches and its legend in one: a dot in the layer's colour, its name and how many points it has. */
export function LayerToggles({ markers, visible, onChange }: Props) {
  const count = (kind: MarkerKind) => markers.filter((m) => m.kind === kind).length;
  const keyPermits = markers.filter((m) => m.kind === "permit" && m.highlight).length;
  // Listed most-useful first; the drawing order lives in LAYERS.
  const order: MarkerKind[] = ["live", "permit", "case311", "place", "you"];

  return (
    <ToggleGroup
      type="multiple"
      size="sm"
      spacing={0.5}
      value={[...visible]}
      onValueChange={(v) => onChange(new Set(v as MarkerKind[]))}
      aria-label="Map layers"
      className="flex-wrap justify-end"
    >
      {order.map((kind) => {
        const layer = LAYERS.find((l) => l.kind === kind)!;
        const n = count(kind);
        return (
          <ToggleGroupItem key={kind} value={kind} aria-label={`${layer.name}: ${n}`} className="gap-1.5 data-[state=off]:opacity-60">
            <span className="size-2.5 shrink-0 rounded-full ring-1 ring-black/20" style={{ background: layer.color }} />
            {layer.name}
            {kind !== "you" && <span className="tabular-nums opacity-70">{n}</span>}
            {kind === "permit" && keyPermits > 0 && (
              <span className="inline-flex items-center gap-1 tabular-nums" title="Permits that matter most for your question">
                <span className="size-2 rounded-full" style={{ background: KEY_PERMIT_COLOR }} />
                {keyPermits} key
              </span>
            )}
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
}
