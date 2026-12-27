"use client";

import { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import type * as maplibregl from "maplibre-gl";
import { OPENFREEMAP_STYLES } from "@/lib/env/client";

export function LocationPickerMap({
  lat,
  lng,
  onChange,
}: {
  lat: number;
  lng: number;
  onChange: (coords: { lat: number; lng: number }) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const readyRef = useRef(false);
  const { resolvedTheme } = useTheme();
  const [failed, setFailed] = useState<string | null>(null);

  const styleUrl = resolvedTheme === "dark" ? OPENFREEMAP_STYLES.dark : OPENFREEMAP_STYLES.light;

  useEffect(() => {
    let cancelled = false;

    async function init() {
      if (!containerRef.current || mapRef.current) return;
      try {
        const ml = await import("maplibre-gl");
        if (cancelled || !containerRef.current) return;
        ml.setWorkerUrl("/maplibre-gl-worker.mjs");

        const map = new ml.Map({
          container: containerRef.current,
          style: styleUrl,
          center: [lng, lat],
          zoom: 14,
          attributionControl: { compact: true },
        });
        map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");

        const marker = new ml.Marker({ draggable: true, color: "#0B6E69" })
          .setLngLat([lng, lat])
          .addTo(map);

        marker.on("dragend", () => {
          const pos = marker.getLngLat();
          onChange({ lat: Number(pos.lat.toFixed(6)), lng: Number(pos.lng.toFixed(6)) });
        });

        map.on("click", (e: maplibregl.MapMouseEvent) => {
          marker.setLngLat(e.lngLat);
          onChange({ lat: Number(e.lngLat.lat.toFixed(6)), lng: Number(e.lngLat.lng.toFixed(6)) });
        });

        map.on("load", () => {
          if (cancelled) return;
          readyRef.current = true;
          setFailed(null);
        });

        map.on("error", (ev) => {
          const msg = ev?.error?.message ?? "";
          if (!cancelled && !readyRef.current && msg.toLowerCase().includes("worker")) {
            setFailed(
              "Map worker failed to load. Use the latitude and longitude inputs below instead."
            );
          }
        });

        mapRef.current = map;
        markerRef.current = marker;
      } catch {
        if (!cancelled) {
          setFailed("Map tiles are unavailable right now. Use the coordinate inputs below.");
        }
      }
    }

    init();
    return () => {
      cancelled = true;
      markerRef.current?.remove();
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (markerRef.current && mapRef.current) {
      markerRef.current.setLngLat([lng, lat]);
      mapRef.current.easeTo({ center: [lng, lat] });
    }
  }, [lat, lng]);

  useEffect(() => {
    if (mapRef.current && readyRef.current) {
      mapRef.current.setStyle(styleUrl);
    }
  }, [styleUrl]);

  if (failed) {
    return (
      <div className="flex h-48 items-center justify-center rounded-xl border border-border bg-elevated px-4 text-center text-xs text-muted">
        {failed}
      </div>
    );
  }

  return (
    <div className="h-64 w-full overflow-hidden rounded-xl border border-border bg-elevated sm:h-72">
      <div
        ref={containerRef}
        className="h-full w-full"
        aria-label="Drag marker or click map to set issue location"
      />
    </div>
  );
}
