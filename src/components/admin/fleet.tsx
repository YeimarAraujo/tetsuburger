"use client";
import { useEffect, useState, useRef, useCallback } from "react";
import type { Map as LeafMap, Marker, Polyline, Layer } from "leaflet";
import "leaflet/dist/leaflet.css";
import { createClient } from "@/lib/supabase/client";
import {
  contact,
  distance,
  freshness,
  newer,
  phaseLabel,
  type Fix,
  type Phase,
} from "@/features/delivery/logistics";
import { Button } from "@/components/ui/button";
import {
  Crosshair,
  MapPinned,
  Navigation,
  Phone,
  MessageCircle,
} from "lucide-react";
import { toast } from "sonner";
type Point = { latitude: number; longitude: number };
type Driver = {
  id: string;
  name: string;
  phone: string;
  available: boolean;
  last_seen_at: string;
};
type Job = Phase & {
  id: string;
  courier_id: string;
  destination?: Point;
  orders: {
    order_number: number;
    customer_name: string;
    customer_address: string;
    customer_phone: string;
    status: string;
  };
};
type Snapshot = {
  drivers: Driver[];
  jobs: Job[];
  locations: Fix[];
  kitchen?: Point;
  locked: boolean;
};
type Route = {
  path: [number, number][];
  durationSeconds: number;
  distanceMeters: number;
  provider: string;
};
const api = "/api/v1/admin/delivery/fleet";
const xy = (p: Point): [number, number] => [p.latitude, p.longitude];
function state(d: Driver, j: Job | undefined, f: Fix | undefined, now: number) {
  if (!d.available) return ["Fuera de servicio", "#64748b"];
  if (f && freshness(f.captured_at, now))
    return ["GPS desactualizado", "#dc2626"];
  if (freshness(d.last_seen_at, now) && !f) return ["Desconectado", "#64748b"];
  return j
    ? [
        phaseLabel(j, j.orders.status),
        j.orders.status === "EN_CAMINO" ? "#ea580c" : "#2563eb",
      ]
    : ["Disponible", "#059669"];
}
function popupText(text: string) {
  const span = document.createElement("span");
  span.textContent = text;
  return span;
}
export function Fleet({ admin }: { admin: boolean }) {
  const [data, set] = useState<Snapshot>();
  const [now, tick] = useState(0);
  const [live, status] = useState(false),
    [failed, fail] = useState(false);
  const [selected, select] = useState(""),
    [follow, track] = useState(false);
  const [routes, route] = useState<Record<string, Route>>({});
  const [map, init] = useState<{ L: typeof import("leaflet"); m: LeafMap }>();
  const host = useRef<HTMLDivElement>(null);
  const markers = useRef(
    new Map<
      string,
      { pin: Marker; icon: string; frame: number; stamp: string }
    >(),
  );
  const stops = useRef(new Map<string, Layer>());
  const paths = useRef(new Map<string, Polyline>());
  const drawn = useRef(new Map<string, Route>());
  const attempts = useRef(new Map<string, { time: number; at: Point }>());
  const [editing, edit] = useState(false);
  const [reload, refresh] = useState(0);
  const all = useCallback(() => {
    if (!map) return;
    const points = [...markers.current.values()].map((o) => o.pin.getLatLng());
    for (const s of stops.current.values())
      points.push((s as Marker).getLatLng());
    if (points.length)
      map.m.fitBounds(map.L.latLngBounds(points), {
        padding: [40, 40],
        maxZoom: 16,
      });
  }, [map]);
  useEffect(() => {
    let alive = true,
      pending = false,
      again = false;
    const db = createClient(),
      controller = new AbortController();
    async function load() {
      if (!alive) return;
      if (pending) {
        again = true;
        return;
      }
      pending = true;
      try {
        const res = await fetch(api, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) throw Error();
        const snapshot: Snapshot = await res.json();
        if (alive) {
          set((prev) => ({
            ...snapshot,
            locations: snapshot.locations.map((f) => {
              const old = prev?.locations.find(
                (x) => x.courier_id === f.courier_id,
              );
              return old &&
                !newer(old, f) &&
                old.assignment_id === f.assignment_id
                ? old
                : f;
            }),
          }));
          fail(false);
          tick(Date.now());
        }
      } catch {
        if (alive) fail(true);
      } finally {
        pending = false;
        if (again) {
          again = false;
          void load();
        }
      }
    }
    const ch = db
      .channel("fleet-gps")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "delivery_latest_locations" },
        (e) => {
          if (!alive) return;
          if (e.eventType === "DELETE") {
            void load();
            return;
          }
          const f = e.new as Fix;
          set((prev) => {
            if (
              !prev ||
              !newer(
                prev.locations.find((l) => l.courier_id === f.courier_id),
                f,
              )
            )
              return prev;
            return {
              ...prev,
              locations: [
                ...prev.locations.filter((l) => l.courier_id !== f.courier_id),
                f,
              ],
            };
          });
          tick(Date.now());
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "delivery_assignments" },
        () => void load(),
      )
      .subscribe((s) => {
        if (alive) {
          status(s === "SUBSCRIBED");
          if (s === "SUBSCRIBED") void load();
        }
      });
    void load();
    const timer = setInterval(load, 20000),
      clock = setInterval(() => tick(Date.now()), 5000);
    window.addEventListener("online", load);
    return () => {
      alive = false;
      controller.abort();
      clearInterval(timer);
      clearInterval(clock);
      window.removeEventListener("online", load);
      void db.removeChannel(ch);
    };
  }, [reload]);
  useEffect(() => {
    let disposed = false;
    let remove = () => {};
    const pins = markers.current;
    import("leaflet")
      .then((L) => {
        if (!host.current || disposed) return;
        const m = L.map(host.current, { scrollWheelZoom: false }).setView(
          [10.45, -73.25],
          13,
        );
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution:
            '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        }).addTo(m);
        const observer = new ResizeObserver(() => m.invalidateSize());
        observer.observe(host.current);
        init({ L, m });
        remove = () => {
          for (const item of pins.values()) cancelAnimationFrame(item.frame);
          observer.disconnect();
          m.remove();
        };
      })
      .catch(() => toast.error("No se pudo iniciar el mapa."));
    return () => {
      disposed = true;
      remove();
    };
  }, []);
  useEffect(() => {
    if (!map || !editing) return;
    const click = async (e: import("leaflet").LeafletMouseEvent) => {
      if (
        !confirm(
          "¿Confirmas el punto de recogida en la calle 38 #24-38, La Manuelita?",
        )
      )
        return;
      try {
        const res = await fetch(api, {
          method: "POST",
          body: JSON.stringify({
            pickup: { latitude: e.latlng.lat, longitude: e.latlng.lng },
          }),
        });
        if (!res.ok) throw Error();
        edit(false);
        refresh((n) => n + 1);
      } catch {
        toast.error("No se pudo guardar la cocina.");
      }
    };
    map.m.on("click", click);
    return () => {
      map.m.off("click", click);
    };
  }, [map, editing]);
  const fitted = useRef(false);
  useEffect(() => {
    if (!map || !data) return;
    const { L, m } = map;
    const keep = new Set<string>(),
      destinations = new Set<string>(),
      activeRoutes = new Set<string>();
    function stop(id: string, p: Point, title: string, color: string) {
      destinations.add(id);
      const old = stops.current.get(id) as Marker | undefined;
      if (old) {
        old.setLatLng(xy(p));
        return;
      }
      const marker = L.circleMarker(xy(p), {
        radius: 9,
        weight: 3,
        color: "white",
        fillColor: color,
        fillOpacity: 1,
      })
        .addTo(m)
        .bindTooltip(popupText(title), { permanent: true, direction: "top" });
      stops.current.set(id, marker);
    }
    if (data.kitchen) stop("shop", data.kitchen, "Tetsu Burger", "#171717");
    for (const j of data.jobs) {
      const f = data.locations.find((l) => l.courier_id === j.courier_id);
      if (!j.destination) continue;
      stop(j.id, j.destination, "#" + j.orders.order_number, "#ef5525");
      if (!f || freshness(f.captured_at, now)) continue;
      activeRoutes.add(j.id);
      const last = attempts.current.get(j.id),
        r = routes[j.id];
      if (
        !last ||
        (now - last.time > 65000 &&
          (!r || distance(last.at, f) > 250 || now - last.time > 300000))
      ) {
        attempts.current.set(j.id, { time: now, at: f });
        fetch(api, { method: "POST", body: JSON.stringify({ id: j.id }) })
          .then(async (res) => {
            if (res.ok) {
              const next: Route = await res.json();
              if (attempts.current.has(j.id))
                route((prev) => ({ ...prev, [j.id]: next }));
            }
          })
          .catch(() => {});
      }
      if (r && drawn.current.get(j.id) !== r) {
        const path = paths.current.get(j.id);
        if (path) path.setLatLngs(r.path);
        else
          paths.current.set(
            j.id,
            L.polyline(r.path, {
              color: "#ea580c",
              weight: 4,
              opacity: 0.8,
            }).addTo(m),
          );
        drawn.current.set(j.id, r);
      }
    }
    for (const [id, p] of paths.current)
      if (!activeRoutes.has(id)) {
        p.remove();
        paths.current.delete(id);
        drawn.current.delete(id);
      }
    for (const id of attempts.current.keys())
      if (!activeRoutes.has(id)) attempts.current.delete(id);
    for (const [id, p] of stops.current)
      if (!destinations.has(id)) {
        p.remove();
        stops.current.delete(id);
      }
    let newDriver=false;
    for (const f of data.locations) {
      const d = data.drivers.find((x) => x.id === f.courier_id);
      if (!d?.available || now - Date.parse(f.captured_at) > 900000) continue;
      keep.add(d.id);
      const job =
        data.jobs.find((j) => j.id === f.assignment_id) ??
        data.jobs.find((j) => j.courier_id === d.id);
      const [label, color] = state(d, job, f, now);
      const html =
        '<div style="border:2px solid white;box-shadow:0 2px 8px #0004;border-radius:50%;text-align:center;font-size:19px;line-height:28px;color:white;background:' +
        color +
        ";transform:rotate(" +
        (Number(f.heading) || 0) +
        'deg)">' +
        (f.heading == null ? "●" : "▲") +
        "</div>";
      const key = html + label + d.name;
      let entry = markers.current.get(d.id);
      if (!entry || entry.icon !== key) {
        const icon = L.divIcon({
          className: "driver-pin",
          html,
          iconSize: [32, 32],
        });
        if (!entry) {
          newDriver=true;
          const pin = L.marker(xy(f), { icon })
            .addTo(m)
            .on("click", () => {
              select(d.id);
              track(false);
            });
          entry = { pin, icon: key, stamp: "", frame: 0 };
          markers.current.set(d.id, entry);
        } else entry.pin.setIcon(icon);
        entry.icon = key;
        entry.pin
          .unbindTooltip()
          .bindTooltip(popupText(d.name + " · " + label), {
            permanent: true,
            direction: "right",
          });
      }
      if (entry.stamp !== f.captured_at) {
        entry.stamp = f.captured_at;
        cancelAnimationFrame(entry.frame);
        const start = performance.now(),
          from = entry.pin.getLatLng(),
          target = entry;
        function step(t: number) {
          const k = Math.min(1, (t - start) / 850);
          target.pin.setLatLng([
            from.lat + (f.latitude - from.lat) * k,
            from.lng + (f.longitude - from.lng) * k,
          ]);
          if (k < 1) target.frame = requestAnimationFrame(step);
        }
        entry.frame = requestAnimationFrame(step);
        if (follow && selected === d.id)
          m.panTo(xy(f), { animate: true, duration: 0.8 });
      }
    }
    for (const [id, e] of markers.current)
      if (!keep.has(id)) {
        cancelAnimationFrame(e.frame);
        e.pin.remove();
        markers.current.delete(id);
      }
    if ((newDriver&&!follow&&!selected)||(!fitted.current && (keep.size || destinations.size))) {
      fitted.current = true;
      all();
    }
  }, [map, data, now, follow, selected, routes, all]);
  const driver = data?.drivers.find((d) => d.id === selected);
  const fix = data?.locations.find((l) => l.courier_id === selected);
  const phone = contact(driver?.phone, "", "");
  return (
    <div className="space-y-3 p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span role="status">
          {failed
            ? "Sin conexión · reintentando"
            : !data
              ? "Cargando…"
              : live
                ? "● En vivo"
                : "Reconectando · consulta cada 20 s"}
        </span>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            track(false);
            all();
          }}
        >
          <MapPinned />
          Ver todos
        </Button>
        {admin && !data?.locked && (
          <Button size="sm" variant="outline" onClick={() => edit(!editing)}>
            {editing ? "Cancelar" : "Fijar cocina"}
          </Button>
        )}
      </div>
      {editing && <p>Toca el punto de recogida en el mapa.</p>}
      <div className="grid gap-3 lg:grid-cols-[1fr_320px]">
        <div
          className="relative z-0 h-[48vh] min-h-80 rounded-2xl lg:h-[560px]"
          ref={host}
        />
        <aside className="max-h-[560px] space-y-2 overflow-y-auto text-sm">
          {data && !data.drivers.length && (
            <p>Sin domiciliarios internos activos.</p>
          )}
          {data?.drivers.map((d) => {
            const f = data.locations.find((l) => l.courier_id === d.id),
              j =
                data.jobs.find((j) => j.id === f?.assignment_id) ??
                data.jobs.find((j) => j.courier_id === d.id);
            const [label, color] = state(d, j, f, now);
            return (
              <button
                className="flex w-full flex-wrap items-center justify-between gap-1 rounded-xl border p-3 text-left aria-pressed:bg-orange-500/10"
                key={d.id}
                aria-pressed={selected === d.id}
                onClick={() => {
                  select(d.id);
                  track(false);
                  if (f) map?.m.setView(xy(f), 16);
                }}
              >
                <b>{d.name}</b>
                <span style={{ color }}>{label}</span>
              </button>
            );
          })}
          {driver && (
            <section className="grid gap-2 rounded-xl border bg-muted/30 p-3">
              <strong>
                {driver.name} · {driver.phone || "Sin teléfono"}
              </strong>
              {phone && (
                <div className="flex gap-3">
                  <a href={phone.tel}>
                    <Phone className="inline size-4" /> Llamar
                  </a>
                  <a href={"https://wa.me/" + phone.tel.slice(5)}>
                    <MessageCircle className="inline size-4" /> WhatsApp
                  </a>
                </div>
              )}
              {fix ? (
                <>
                  <span>
                    {Math.max(
                      0,
                      Math.floor((now - Date.parse(fix.captured_at)) / 1000),
                    )}{" "}
                    s desde GPS · ±{Math.round(fix.accuracy)} m ·{" "}
                    {fix.speed == null
                      ? "Sin velocidad"
                      : Math.round(fix.speed * 3.6) + " km/h"}
                  </span>
                  <Button size="sm" onClick={() => map?.m.setView(xy(fix), 17)}>
                    <Crosshair />
                    Centrar
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      track(!follow);
                      map?.m.panTo(xy(fix));
                    }}
                  >
                    <Navigation />
                    {follow ? "Dejar de seguir" : "Seguir"}
                  </Button>
                </>
              ) : (
                <p>Sin señal GPS reciente</p>
              )}
              {data?.jobs
                .filter((j) => j.courier_id === driver.id)
                .map((j) => {
                  const r = routes[j.id];
                  return (
                    <div key={j.id} className="space-y-1 border-t pt-2">
                      <strong>
                        #{j.orders.order_number} ·{" "}
                        {phaseLabel(j, j.orders.status)}
                      </strong>
                      <p>
                        {j.orders.customer_name} · {j.orders.customer_address}
                      </p>
                      <p>
                        Salida ·{" "}
                        {j.departed_at
                          ? new Date(j.departed_at).toLocaleTimeString(
                              "es-CO",
                              { timeZone: "America/Bogota" },
                            )
                          : "Pendiente"}
                      </p>
                      <p>
                        {!j.destination
                          ? "Sin pin de entrega"
                          : r && fix && !freshness(fix.captured_at, now)
                            ? (r.distanceMeters / 1000).toFixed(1) +
                              " km · " +
                              Math.ceil(r.durationSeconds / 60) +
                              " min estimados · " +
                              r.provider
                            : "Sin estimación de ruta"}
                      </p>
                    </div>
                  );
                })}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
