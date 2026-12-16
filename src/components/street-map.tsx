"use client";
import "leaflet/dist/leaflet.css";
import { useRef, useEffect, useState } from "react";
import type { DeliveryPoint } from "./delivery-point-map";
type Pair = [number, number];
export function StreetMap({
  point,
  center,
  path,
  onChange,
}: {
  point?: DeliveryPoint;
  center?: DeliveryPoint;
  path?: Pair[];
  onChange?: (p: DeliveryPoint) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const callback = useRef(onChange);
  useEffect(() => {
    callback.current = onChange;
  }, [onChange]);
  const lat = point?.latitude,
    lon = point?.longitude,
    cLat = center?.latitude,
    cLon = center?.longitude;
  useEffect(() => {
    let cancelled = false;
    let remove: undefined | (() => void);
    import("leaflet")
      .then((L) => {
        if (cancelled || !el.current) return;
        const map = L.map(el.current, {
          scrollWheelZoom: false,
          attributionControl: true,
        });
        const observer = new ResizeObserver(() => map.invalidateSize());
        observer.observe(el.current);
        remove = () => {
          observer.disconnect();
          map.remove();
        };
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution:
            '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        })
          .on("tileerror", () => setFailed(true))
          .addTo(map);
        const dest: Pair | undefined =
          lat != null && lon != null ? [lat, lon] : undefined;
        const start: Pair | undefined =
          cLat != null && cLon != null ? [cLat, cLon] : undefined;
        map.setView(dest ?? start ?? [10.463, -73.253], dest ? 17 : 13);
        if (path?.length)
          L.polyline(path, { weight: 5, color: "#2857d6" }).addTo(map);
        if (start && !callback.current)
          L.circleMarker(start, {
            radius: 8,
            color: "white",
            fillColor: "#2857d6",
            fillOpacity: 1,
          })
            .bindTooltip("Salida")
            .addTo(map);
        if (dest)
          L.circleMarker(dest, {
            radius: 10,
            color: "white",
            fillColor: "#ec5017",
            fillOpacity: 1,
          })
            .bindTooltip("Entrega", { permanent: true, direction: "top" })
            .addTo(map);
        if (dest && start && !callback.current)
          map.fitBounds([dest, start, ...(path ?? [])], {
            padding: [32, 40],
            maxZoom: 17,
          });
        map.on("click", (e) =>
          callback.current?.({
            latitude: e.latlng.lat,
            longitude: e.latlng.lng,
          }),
        );
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      remove?.();
    };
  }, [lat, lon, cLat, cLon, path]);
  return (
    <>
      <div
        ref={el}
        aria-label="Mapa de entrega"
        style={{
          height: 310,
          borderRadius: 16,
          position: "relative",
          zIndex: 0,
        }}
      />
      {failed && (
        <small>No se pudo cargar todo el mapa. Comprueba la dirección.</small>
      )}
    </>
  );
}
