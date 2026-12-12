import type { HappeningCategory, MarkerKind } from "../../shared/api";

/** Map layers in the order they're listed and drawn (later = on top). */
export const LAYERS: { kind: MarkerKind; name: string; color: string }[] = [
  { kind: "case311", name: "311 requests", color: "#b48cff" },
  { kind: "permit", name: "Permits", color: "#6c8cff" },
  { kind: "place", name: "Offices", color: "#5fbf8f" },
  { kind: "live", name: "Happening now", color: "#ff5c7a" },
  { kind: "you", name: "You", color: "#e0856a" },
];

/** A permit Claude marked as one that matters for the question. */
export const KEY_PERMIT_COLOR = "#e6b450";

export const layerColor = (kind: MarkerKind, highlight?: boolean) =>
  kind === "permit" && highlight ? KEY_PERMIT_COLOR : (LAYERS.find((l) => l.kind === kind)?.color ?? "#999");

export const CATEGORY_LABEL: Record<HappeningCategory, string> = {
  closure: "Closure",
  event: "Event",
  construction: "Construction",
  safety: "Safety",
  meeting: "Meeting",
  transit: "Transit",
  news: "News",
};
