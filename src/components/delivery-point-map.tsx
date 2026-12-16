"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";

const mapId = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID
  || (process.env.NODE_ENV === "development" ? "DEMO_MAP_ID" : undefined);
import {StreetMap} from "./street-map";
export const deliveryMapConfigured = true;
const googleEnabled = Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY && mapId);

export type DeliveryPoint = { latitude: number; longitude: number };
type LatLng = { lat: number; lng: number };
type MapView = {
  addListener(name: "click", listener: (event: { latLng?: { toJSON(): LatLng } }) => void): { remove(): void };
};
type Marker = HTMLElement & { map: MapView | null; position?: LatLng | { toJSON(): LatLng } };
type MapsLibrary = {
  Map: new (element: HTMLElement, options: Record<string, unknown>) => MapView;
  marker: { AdvancedMarkerElement: new (options: Record<string, unknown>) => Marker };
};
type MapWindow = Window & { google?: { maps?: MapsLibrary }; tetsuDeliveryMapsReady?: () => void };

let mapsLoading: Promise<MapsLibrary> | null = null;

function loadMaps() {
  if (mapsLoading) return mapsLoading;
  const scope = window as MapWindow;
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  if (!key) return Promise.reject(new Error("Mapa desactivado"));
  mapsLoading = new Promise<MapsLibrary>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      window.clearTimeout(deadline);
      delete scope.tetsuDeliveryMapsReady;
      script.remove();
      mapsLoading = null;
      reject(new Error("Mapa no disponible"));
    };
    const deadline = window.setTimeout(fail, 8000);
    scope.tetsuDeliveryMapsReady = () => {
      const maps = scope.google?.maps;
      if (!maps?.Map || !maps.marker?.AdvancedMarkerElement) {
        fail();
        return;
      }
      window.clearTimeout(deadline);
      delete scope.tetsuDeliveryMapsReady;
      resolve(maps);
    };
    const options = new URLSearchParams({
      key, v: "weekly", loading: "async", libraries: "marker",
      language: "es", region: "CO", callback: "tetsuDeliveryMapsReady",
    });
    script.src = `https://maps.googleapis.com/maps/api/js?${options}`;
    script.async = true;
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return mapsLoading;
}

export function DeliveryPointMap(props:{point?:DeliveryPoint;center?:DeliveryPoint;onChange:(p:DeliveryPoint)=>void}){
return googleEnabled?<GooglePoint {...props}/>:<StreetMap {...props}/>;
}
function GooglePoint({ point, center, onChange }: {
  point?: DeliveryPoint;
  center?: DeliveryPoint;
  onChange: (point: DeliveryPoint) => void;
}) {
  const container = useRef<HTMLDivElement | null>(null);
  const marker = useRef<Marker | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const initialPoint = useEffectEvent(() => point);
  const camera = useEffectEvent(() => point ?? center);
  const updatePoint = useEffectEvent((value: LatLng) => onChange({ latitude: value.lat, longitude: value.lng }));

  useEffect(() => {
    let disposed = false;
    let removeListeners: (() => void) | undefined;
    const node = container.current;
    if (!node) return;

    void loadMaps().then((maps) => {
      if (disposed) return;
      const origin = camera();
      const map = new maps.Map(node, {
        center: origin ? { lat: origin.latitude, lng: origin.longitude } : { lat: 0, lng: 0 },
        zoom: origin ? 15 : 2,
        mapId,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
      });
      const initial = initialPoint();
      const pin = new maps.marker.AdvancedMarkerElement({
        map, title: "Punto de entrega", gmpDraggable: true,
        position: initial ? { lat: initial.latitude, lng: initial.longitude } : undefined,
      });
      marker.current = pin;
      const click = map.addListener("click", ({ latLng }) => {
        if (latLng) updatePoint(latLng.toJSON());
      });
      const afterDrag = () => {
        const value = pin.position;
        if (value) updatePoint("toJSON" in value ? value.toJSON() : value);
      };
      pin.addEventListener("gmp-dragend", afterDrag);
      removeListeners = () => {
        click.remove();
        pin.removeEventListener("gmp-dragend", afterDrag);
        pin.map = null;
        marker.current = null;
      };
      setLoading(false);
    }).catch(() => {
      if (!disposed) {
        setFailed(true);
        setLoading(false);
      }
    });
    return () => {
      disposed = true;
      removeListeners?.();
    };
  }, []);

  useEffect(() => {
    if (marker.current) marker.current.position = point ? { lat: point.latitude, lng: point.longitude } : undefined;
  }, [point]);

  return (
    <div className="space-y-2">
      <div ref={container} className={`h-64 w-full overflow-hidden rounded-lg bg-muted ${failed ? "hidden" : ""}`} aria-label="Mapa de ubicación" />
      <p role="status" className="text-sm text-muted-foreground">
        {failed ? "El mapa no está disponible. Puedes continuar con los campos del formulario." : loading ? "Cargando mapa…" : "Toca el punto en el mapa o arrastra el marcador."}
      </p>
    </div>
  );
}
