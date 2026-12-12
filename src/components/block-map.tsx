import { latLngBounds, type CircleMarker as LeafletCircleMarker, type MaplibreGL, type PointTuple } from "leaflet";
import { useEffect, useRef, useState } from "react";
import { CircleMarker, MapContainer, Pane, Popup, TileLayer, useMap, ZoomControl } from "react-leaflet";
import type { MapMarker, MarkerKind } from "../../shared/api";
import { LAYERS, layerColor } from "@/lib/layers";

const SF_CENTER: PointTuple = [37.7749, -122.4194];

// The basemap is OpenFreeMap's vector tiles (openfreemap.org: no key, no account, no cap on views), drawn by MapLibre
// under Leaflet's markers: Positron by day, Dark at night, both quiet enough for the coloured layers to read.
// MapLibre is about 1 MB, so it loads after the page. Without WebGL the map falls back to OpenStreetMap's own raster
// tiles, darkened with a CSS filter at night (.bd-tiles-night in index.css).
const VECTOR_STYLE = { light: "https://tiles.openfreemap.org/styles/positron", dark: "https://tiles.openfreemap.org/styles/dark" };
const OSM = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const OFM_ATTRIBUTION = `<a href="https://openfreemap.org">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/">OpenMapTiles</a> Data from ${OSM}`;

/** The vector basemap, or the raster fallback when MapLibre can't start (no WebGL) or fails to load. */
function Basemap({ dark }: { dark: boolean }) {
  const map = useMap();
  const [fallback, setFallback] = useState(false);
  const layer = useRef<MaplibreGL | null>(null);
  const darkRef = useRef(dark);
  darkRef.current = dark;

  useEffect(() => {
    let cancelled = false;
    let added: MaplibreGL | null = null;
    Promise.all([
      import("maplibre-gl"),
      // MapLibre 6 finds its tile worker with new URL(variable, import.meta.url), which Vite can't follow, so the worker
      // (one self-contained file) ships as an asset and MapLibre is told where it is.
      import("maplibre-gl/dist/maplibre-gl-worker.mjs?url"),
      import("@maplibre/maplibre-gl-leaflet"),
      import("maplibre-gl/dist/maplibre-gl.css"),
    ])
      .then(([maplibre, worker, { maplibreGL }]) => {
        if (cancelled) return;
        maplibre.setWorkerUrl(worker.default);
        const gl = maplibreGL({ style: darkRef.current ? VECTOR_STYLE.dark : VECTOR_STYLE.light, attributionControl: false });
        gl.addTo(map); // throws when the browser has no WebGL
        added = layer.current = gl;
        map.attributionControl?.addAttribution(OFM_ATTRIBUTION);
      })
      .catch(() => {
        if (!cancelled) setFallback(true);
      });
    return () => {
      cancelled = true;
      added?.remove();
      map.attributionControl?.removeAttribution(OFM_ATTRIBUTION);
      layer.current = null;
    };
  }, [map]);

  useEffect(() => {
    layer.current?.getMaplibreMap().setStyle(dark ? VECTOR_STYLE.dark : VECTOR_STYLE.light);
  }, [dark]);

  if (!fallback) return null;
  return (
    <TileLayer
      url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      attribution={OSM}
      className={dark ? "bd-tiles-night" : "bd-tiles-day"}
      maxZoom={19}
    />
  );
}

/** Space the floating panel covers, so fitting and focusing aim at the part of the map you can see. */
export interface MapInsets {
  topLeft: PointTuple;
  bottomRight: PointTuple;
}

export interface MapFocus {
  id: string;
  /** Bumped on every click, so focusing the same item twice flies there again. */
  nonce: number;
}

interface Props {
  markers: MapMarker[];
  visible: ReadonlySet<MarkerKind>;
  focus: MapFocus | null;
  insets: MapInsets;
  dark: boolean;
}

function radius(m: MapMarker) {
  if (m.kind === "live") return 10;
  if (m.kind === "you") return 9;
  if (m.kind === "place" || m.highlight) return 8;
  return m.kind === "case311" ? 4 : 5;
}

/** Fits the map to each new answer, and flies to a marker when the panel asks for one. */
function Camera({ markers, focus, insets, refs }: Pick<Props, "markers" | "focus" | "insets"> & { refs: Map<string, LeafletCircleMarker> }) {
  const map = useMap();
  const insetsRef = useRef(insets);
  insetsRef.current = insets;

  useEffect(() => {
    const pts = markers.map((m) => [m.lat, m.lon] as PointTuple);
    if (!pts.length) return;
    const { topLeft, bottomRight } = insetsRef.current;
    if (pts.length === 1) {
      map.setView(pts[0], 16);
      return;
    }
    map.fitBounds(latLngBounds(pts), { paddingTopLeft: topLeft, paddingBottomRight: bottomRight, maxZoom: 17 });
  }, [map, markers]);

  useEffect(() => {
    if (!focus) return;
    const m = markers.find((x) => x.id === focus.id);
    if (!m) return;
    const { topLeft, bottomRight } = insetsRef.current;
    const zoom = Math.max(map.getZoom(), 17);
    // Centre the marker in the uncovered part of the map, not under the panel.
    const shift: PointTuple = [(topLeft[0] - bottomRight[0]) / 2, (topLeft[1] - bottomRight[1]) / 2];
    const target = map.unproject(map.project([m.lat, m.lon], zoom).subtract(shift), zoom);
    map.once("moveend", () => refs.get(m.id)?.openPopup());
    map.flyTo(target, zoom, { duration: 0.8 });
  }, [map, focus, markers, refs]);

  return null;
}

export function BlockMap({ markers, visible, focus, insets, dark }: Props) {
  const refs = useRef(new Map<string, LeafletCircleMarker>()).current;

  return (
    <MapContainer center={SF_CENTER} zoom={13} zoomControl={false} className="size-full" aria-label="Map of the block">
      <Basemap dark={dark} />
      <ZoomControl position="bottomright" />
      {LAYERS.map((layer, i) => (
        <Pane key={layer.kind} name={`bd-${layer.kind}`} style={{ zIndex: 410 + i }}>
          {visible.has(layer.kind) &&
            markers
              .filter((m) => m.kind === layer.kind)
              .map((m) => {
                const color = layerColor(m.kind, m.highlight);
                return (
                  <CircleMarker
                    key={m.id}
                    ref={(r) => {
                      if (r) refs.set(m.id, r);
                      else refs.delete(m.id);
                    }}
                    center={[m.lat, m.lon]}
                    radius={radius(m)}
                    pane={`bd-${layer.kind}`}
                    className={m.kind === "live" ? "bd-live-marker" : undefined}
                    pathOptions={{
                      color: m.kind === "you" ? "#fff" : color,
                      fillColor: color,
                      fillOpacity: 0.88,
                      weight: m.kind === "you" ? 3 : m.kind === "live" ? 2 : 1,
                    }}
                  >
                    <Popup autoPanPaddingTopLeft={insets.topLeft} autoPanPaddingBottomRight={insets.bottomRight} maxWidth={300}>
                      <div className="font-semibold">{m.label}</div>
                      {m.detail && <div className="mt-1 whitespace-pre-wrap text-[12.5px] opacity-85">{m.detail}</div>}
                      {m.url && (
                        <a className="mt-1.5 inline-block font-medium" href={m.url} target="_blank" rel="noopener noreferrer">
                          Source ↗
                        </a>
                      )}
                    </Popup>
                  </CircleMarker>
                );
              })}
        </Pane>
      ))}
      <Camera markers={markers} focus={focus} insets={insets} refs={refs} />
    </MapContainer>
  );
}
