"use client";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { Point } from "@/features/delivery/lab";
import type { CircleMarker } from "leaflet";

export function LabMap({
  point,
  center,
  path,
  fleet,
}: {
  fleet?: {driver:string;point:Point;name:string;captured_at:string}[];
  point?: Point;
  center?: Point;
  path?: [number, number][];
}) {
  const host = useRef<HTMLDivElement>(null);
  const [loaded, ready] = useState<{
    L: typeof import("leaflet");
    map: import("leaflet").Map;
  }>();
  const pin = useRef<CircleMarker | null>(null);
  const pins=useRef(new Map<string,{marker:CircleMarker;stamp:string;frame:number}>());
  const { latitude, longitude } = point??{latitude:10.46,longitude:-73.25};
  const destination=!!point;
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
      if(destination)L.circleMarker([latitude, longitude], { radius: 9, color: "#eb571b" })
        .bindTooltip("Destino", { permanent: true })
        .addTo(map);
      const resize = new ResizeObserver(() => map.invalidateSize());
      resize.observe(host.current);
      ready({ L, map });
      const registry=pins.current;
      cleanup = () => {
        for(const p of registry.values())cancelAnimationFrame(p.frame);
        registry.clear();
        resize.disconnect();
        pin.current = null;
        map.remove();
      };
    });
    return () => {
      dead = true;
      cleanup?.();
    };
  }, [latitude, longitude,destination]);
  useEffect(()=>{
    if(!loaded||!fleet)return;
    const {L,map}=loaded;
    const registry=pins.current;
    for(const [id,p] of registry)if(!fleet.some(f=>f.driver===id)){
      cancelAnimationFrame(p.frame);p.marker.remove();registry.delete(id);
    }
    let added=false;
    for(const f of fleet){
      const pos:[number,number]=[f.point.latitude,f.point.longitude];
      let entry=registry.get(f.driver);
      if(!entry){
        const label=document.createElement("strong");label.textContent=f.name;
        const marker=L.circleMarker(pos,{radius:9,weight:3,color:"white",fillOpacity:1}).bindTooltip(label,{permanent:true,direction:"top"}).addTo(map);
        entry={marker,stamp:"",frame:0};registry.set(f.driver,entry);added=true;
      }
      const p=entry;
      if(p.stamp>f.captured_at)continue;
      p.marker.setStyle({fillColor:Date.now()-Date.parse(f.captured_at)>90000?"#dc2626":"#2563eb"});
      if(p.stamp===f.captured_at)continue;
      cancelAnimationFrame(p.frame);p.stamp=f.captured_at;
      const start=performance.now(),from=p.marker.getLatLng();
      const move=(t:number)=>{
        const k=Math.min(1,Math.max(0,(t-start)/850));
        p.marker.setLatLng([from.lat+(pos[0]-from.lat)*k,from.lng+(pos[1]-from.lng)*k]);
        if(k<1)p.frame=requestAnimationFrame(move);
      };
      p.frame=requestAnimationFrame(move);
    }
    if(added)map.fitBounds(fleet.map(f=>[f.point.latitude,f.point.longitude] as [number,number]),{padding:[46,46],maxZoom:16});
  },[loaded,fleet]);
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
      aria-label={fleet?"Domiciliarios en prueba":"Ruta de prueba"}
    />
  );
}
