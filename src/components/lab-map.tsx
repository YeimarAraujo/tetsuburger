"use client";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { Point } from "@/features/delivery/lab";
import type { CircleMarker } from "leaflet";

export function LabMap({
  point,
  center,
  path,
}: {
  point: Point;
  center?: Point;
  path?: [number, number][];
}) {
  const host = useRef<HTMLDivElement>(null);
  const [loaded, ready] = useState<{
    L: typeof import("leaflet");
    map: import("leaflet").Map;
  }>();
  const pin = useRef<CircleMarker | null>(null);
  const { latitude, longitude } = point;
  useEffect(() => {
    let dead = false,
      cleanup: (() => void) | undefined;
    void import("leaflet").then((L) => {
      if (!host.current || dead) return;
      const map = L.map(host.current, { scrollWheelZoom: false }).setView(
        [latitude, longitude],
        15,
      );
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution:
          '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      L.circleMarker([latitude, longitude], { radius: 9, color: "#eb571b" })
        .bindTooltip("Destino", { permanent: true })
        .addTo(map);
      const resize = new ResizeObserver(() => map.invalidateSize());
      resize.observe(host.current);
      ready({ L, map });
      cleanup = () => {
        resize.disconnect();
        pin.current = null;
        map.remove();
      };
    });
    return () => {
      dead = true;
      cleanup?.();
    };
  }, [latitude, longitude]);
  useEffect(() => {
    if (!loaded || !path?.length) return;
    const line = loaded.L.polyline(path, { weight: 4 }).addTo(loaded.map);
    loaded.map.fitBounds(line.getBounds(), { padding: [24, 24] });
    return () => {
      line.remove();
    };
  }, [loaded, path]);
  useEffect(() => {
    if (!loaded) return;
    if (!center) {
      pin.current?.remove();
      pin.current = null;
      return;
    }
    const pos: [number, number] = [center.latitude, center.longitude];
    if (pin.current) pin.current.setLatLng(pos);
    else {
      pin.current = loaded.L.circleMarker(pos, {
        radius: 8,
        color: "#2468df",
        fillOpacity: 1,
      })
        .bindTooltip("Domi")
        .addTo(loaded.map);
      loaded.map.fitBounds([[latitude, longitude], pos], {
        padding: [24, 24],
        maxZoom: 17,
      });
    }
  }, [loaded, center, latitude, longitude]);
  return (
    <div
      ref={host}
      style={{ height: 260, borderRadius: 14, zIndex: 0 }}
      aria-label="Ruta de prueba"
    />
  );
}
