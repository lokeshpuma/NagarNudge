"use client";

import { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { MapPinOff } from "lucide-react";
import type * as maplibregl from "maplibre-gl";
import type { PublicIssueSummary } from "@/lib/domain/types";
import { BENGALURU_DEMO_CENTER, OPENFREEMAP_STYLES } from "@/lib/env/client";
import { SEVERITY_LABELS, STATUS_LABELS } from "@/lib/utils/format";

const STATUS_DOT_COLORS: Record<string, string> = {
  filed: "#2563A6",
  acknowledged: "#2563A6",
  in_progress: "#B45309",
  escalated: "#B42318",
  resolved_claimed: "#B45309",
  verified: "#16794A",
  reopened: "#B42318",
  rejected: "#566573",
};

function toGeoJson(issues: PublicIssueSummary[]): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: "FeatureCollection",
    features: issues.map((issue) => ({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [issue.lng, issue.lat],
      },
      properties: {
        id: issue.id,
        publicCode: issue.publicCode,
        title: issue.title,
        status: issue.status,
        severity: issue.severity,
        statusLabel: STATUS_LABELS[issue.status],
        severityLabel: SEVERITY_LABELS[issue.severity],
        color: STATUS_DOT_COLORS[issue.status] ?? "#0B6E69",
        isSample: issue.isSample,
      },
    })),
  };
}

export function IssueMap({
  issues,
  onBboxChange,
  selectedCode,
  onSelectIssue,
  onSwitchToList,
}: {
  issues: PublicIssueSummary[];
  onBboxChange?: (bbox: string) => void;
  selectedCode?: string | null;
  onSelectIssue?: (publicCode: string) => void;
  onSwitchToList?: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mlRef = useRef<typeof maplibregl | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const issuesRef = useRef<PublicIssueSummary[]>(issues);
  const readyRef = useRef(false);

  useEffect(() => {
    issuesRef.current = issues;
  }, [issues]);

  const { resolvedTheme } = useTheme();
  const [mapError, setMapError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const styleUrl = resolvedTheme === "dark" ? OPENFREEMAP_STYLES.dark : OPENFREEMAP_STYLES.light;

  const attachDataLayers = (map: maplibregl.Map, ml: typeof maplibregl) => {
    const geo = toGeoJson(issuesRef.current);

    if (!map.getSource("issues")) {
      map.addSource("issues", {
        type: "geojson",
        data: geo,
        cluster: true,
        clusterMaxZoom: 14,
        clusterRadius: 48,
      });
    } else {
      const src = map.getSource("issues") as maplibregl.GeoJSONSource | undefined;
      src?.setData(geo);
    }

    if (!map.getLayer("clusters")) {
      map.addLayer({
        id: "clusters",
        type: "circle",
        source: "issues",
        filter: ["has", "point_count"],
        paint: {
          "circle-color": "#0B6E69",
          "circle-radius": ["step", ["get", "point_count"], 18, 10, 24, 30, 30],
          "circle-stroke-width": 2,
          "circle-stroke-color": "#FFFFFF",
        },
      });
    }

    if (!map.getLayer("cluster-count")) {
      map.addLayer({
        id: "cluster-count",
        type: "symbol",
        source: "issues",
        filter: ["has", "point_count"],
        layout: {
          "text-field": ["get", "point_count_abbreviated"],
          "text-size": 12,
          "text-font": ["Noto Sans Regular"],
        },
        paint: {
          "text-color": "#FFFFFF",
        },
      });
    }

    if (!map.getLayer("unclustered-point")) {
      map.addLayer({
        id: "unclustered-point",
        type: "circle",
        source: "issues",
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": ["get", "color"],
          "circle-radius": 9,
          "circle-stroke-width": 2.5,
          "circle-stroke-color": "#FFFFFF",
        },
      });

      map.on("click", "clusters", async (e: maplibregl.MapLayerMouseEvent) => {
        const features = map.queryRenderedFeatures(e.point, { layers: ["clusters"] });
        const clusterId = features[0]?.properties?.cluster_id;
        const src = map.getSource("issues") as maplibregl.GeoJSONSource | undefined;
        if (src && clusterId !== undefined && features[0]?.geometry.type === "Point") {
          const zoom = await src.getClusterExpansionZoom(Number(clusterId));
          map.easeTo({
            center: features[0].geometry.coordinates as [number, number],
            zoom,
          });
        }
      });

      map.on("click", "unclustered-point", (e: maplibregl.MapLayerMouseEvent) => {
        const feature = e.features?.[0];
        if (!feature || feature.geometry.type !== "Point") return;
        const props = feature.properties as Record<string, string | boolean>;
        const coords = feature.geometry.coordinates as [number, number];
        const publicCode = String(props.publicCode);

        onSelectIssue?.(publicCode);

        popupRef.current?.remove();
        const node = document.createElement("div");
        node.className = "min-w-[200px] space-y-1.5 text-xs";

        const top = document.createElement("div");
        top.className = "flex items-center justify-between gap-2";
        const codeEl = document.createElement("span");
        codeEl.className = "font-semibold tabular text-primary";
        codeEl.textContent = publicCode;
        top.appendChild(codeEl);

        if (props.isSample) {
          const samp = document.createElement("span");
          samp.className = "rounded border border-border px-1.5 py-0.5 text-[10px] text-muted";
          samp.textContent = "Sample";
          top.appendChild(samp);
        }

        const titleEl = document.createElement("p");
        titleEl.className = "font-medium text-fg text-sm leading-snug";
        titleEl.textContent = String(props.title);

        const metaEl = document.createElement("p");
        metaEl.className = "text-muted";
        metaEl.textContent = `${String(props.statusLabel)} · ${String(props.severityLabel)}`;

        const linkEl = document.createElement("a");
        linkEl.href = `/issues/${encodeURIComponent(publicCode)}`;
        linkEl.className =
          "mt-1 inline-flex items-center rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-fg hover:opacity-90";
        linkEl.textContent = "View details";

        node.append(top, titleEl, metaEl, linkEl);

        popupRef.current = new ml.Popup({ offset: 14, closeButton: true })
          .setLngLat(coords)
          .setDOMContent(node)
          .addTo(map);
      });

      map.on("mouseenter", "clusters", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "clusters", () => {
        map.getCanvas().style.cursor = "";
      });
      map.on("mouseenter", "unclustered-point", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "unclustered-point", () => {
        map.getCanvas().style.cursor = "";
      });
    }
  };

  useEffect(() => {
    let cancelled = false;
    let moveTimer: ReturnType<typeof setTimeout> | null = null;
    let loadTimeout: ReturnType<typeof setTimeout> | null = null;

    async function init() {
      if (!containerRef.current || mapRef.current) return;
      try {
        const ml = await import("maplibre-gl");
        if (cancelled || !containerRef.current) return;
        ml.setWorkerUrl("/maplibre-gl-worker.mjs");
        mlRef.current = ml;

        const map = new ml.Map({
          container: containerRef.current,
          style: styleUrl,
          center: [BENGALURU_DEMO_CENTER.lng, BENGALURU_DEMO_CENTER.lat],
          zoom: BENGALURU_DEMO_CENTER.zoom,
          attributionControl: { compact: false },
        });

        map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
        map.addControl(
          new ml.GeolocateControl({
            positionOptions: { enableHighAccuracy: false, timeout: 10000 },
            trackUserLocation: false,
            showUserLocation: true,
          }),
          "top-right"
        );

        loadTimeout = setTimeout(() => {
          if (!cancelled && !readyRef.current) {
            setMapError(
              "Map tiles took too long to load. Check your internet connection or switch to List view."
            );
          }
        }, 15000);

        map.on("load", () => {
          if (cancelled) return;
          if (loadTimeout) clearTimeout(loadTimeout);
          readyRef.current = true;
          attachDataLayers(map, ml);
          setMapError(null);
          setReady(true);
        });

        map.on("styledata", () => {
          if (cancelled || !map.isStyleLoaded()) return;
          attachDataLayers(map, ml);
        });

        map.on("error", (ev) => {
          const msg = ev?.error?.message ?? "";
          if (!cancelled && !readyRef.current && msg.toLowerCase().includes("worker")) {
            setMapError(
              "Map worker failed to load in this browser. You can browse all issues in List view."
            );
          }
        });

        map.on("moveend", () => {
          if (!onBboxChange) return;
          if (moveTimer) clearTimeout(moveTimer);
          moveTimer = setTimeout(() => {
            const b = map.getBounds();
            const minLng = Math.max(-180, b.getWest());
            const minLat = Math.max(-90, b.getSouth());
            const maxLng = Math.min(180, b.getEast());
            const maxLat = Math.min(90, b.getNorth());
            if (maxLng - minLng <= 4.9 && maxLat - minLat <= 4.9) {
              onBboxChange(
                `${minLng.toFixed(4)},${minLat.toFixed(4)},${maxLng.toFixed(4)},${maxLat.toFixed(4)}`
              );
            }
          }, 300);
        });

        mapRef.current = map;
      } catch {
        if (!cancelled) {
          setMapError("Interactive map is unavailable in this browser. Use List view instead.");
        }
      }
    }

    init();

    return () => {
      cancelled = true;
      if (moveTimer) clearTimeout(moveTimer);
      if (loadTimeout) clearTimeout(loadTimeout);
      popupRef.current?.remove();
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update map style smoothly when theme changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    map.setStyle(styleUrl);
  }, [styleUrl, ready]);

  // Update GeoJSON data when issues change without recreating map
  useEffect(() => {
    const map = mapRef.current;
    const ml = mlRef.current;
    if (!map || !ml || !ready) return;
    if (map.isStyleLoaded()) {
      attachDataLayers(map, ml);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issues, ready]);

  // Pan when a card in the list selects an issue
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedCode) return;
    const target = issues.find((i) => i.publicCode === selectedCode);
    if (target) {
      map.easeTo({ center: [target.lng, target.lat], zoom: Math.max(map.getZoom(), 14) });
    }
  }, [selectedCode, issues]);

  if (mapError) {
    return (
      <div className="flex h-full min-h-[300px] flex-col items-center justify-center rounded-xl border border-border bg-elevated p-6 text-center">
        <MapPinOff className="h-8 w-8 text-muted mb-2" aria-hidden="true" />
        <p className="font-medium text-fg">Map unavailable</p>
        <p className="mt-1 max-w-sm text-xs text-muted">{mapError}</p>
        {onSwitchToList && (
          <button
            type="button"
            onClick={onSwitchToList}
            className="mt-4 rounded-lg bg-primary px-3.5 py-2 text-xs font-medium text-primary-fg"
          >
            Open List view
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl border border-border bg-elevated">
      <div ref={containerRef} className="h-full w-full" aria-label="Interactive civic issues map" />
      {!ready && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-elevated/70 text-xs text-muted">
          Loading OpenFreeMap tiles…
        </div>
      )}
    </div>
  );
}
