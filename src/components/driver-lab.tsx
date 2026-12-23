"use client";
import { useState, useRef, useEffect } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requestLab, useLab } from "@/features/delivery/use-lab";
import {contact} from "@/features/delivery/logistics";
import styles from "@/features/delivery/reparto.module.css";
import {Bike,Route,History,UserRound,Phone,MapPin,MessageCircle,Navigation} from "lucide-react";
import { LabMap } from "./lab-map";
import { LocationPermission } from "./location-permission";
export function DriverLab({
  token,
  db,
  initial,activateAlerts,pushInfo,
  exit,
}: {
  token: string;
  db: SupabaseClient;
  initial: string;
  activateAlerts:()=>Promise<boolean|undefined>;
  pushInfo:string;
  exit: () => void;
}) {
  const { view: v, run, act, error, busy, route, hideRoute } = useLab("driver", db, token);
  const [code, type] = useState(initial),
    [gps, toggle] = useState(false),
    [note, say] = useState("");
  const [tab,select]=useState(0),[phone,change]=useState("");
  const links=contact(phone,"Cliente de prueba",v?.drivers[v.me??""]?.name??"Repartidor");
  const jobs=v?.jobs.filter(j=>tab===2?["Entregado","Cancelado"].includes(j.stage):tab===1?!!j.driver&&!["Entregado","Cancelado"].includes(j.stage):tab===0&&!["Entregado","Cancelado"].includes(j.stage));
  const scanner = useRef<HTMLInputElement>(null);
  const seen = useRef(new Set<string>());
  const current = v?.code,
    lab = v?.id;
  async function join(value: string) {
    let device;
    try {
      const sub = await (
        await navigator.serviceWorker?.getRegistration("/reparto")
      )?.pushManager?.getSubscription();
      if (sub && Notification.permission === "granted") {
        const res = await fetch("/api/v1/driver/devices", {
          method: "POST",
          headers: {
            Authorization: "Bearer " + token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ platform: "web", subscription: sub.toJSON() }),
        });
        device = (await res.json()).data?.id;
      }
    } catch {}
    if(await run("join", { code: value, device })&&!current&&!initial)toggle(true);
  }
  const auto = useRef(false);
  useEffect(() => {
    if (initial && !auto.current) {
      auto.current = true;
      void join(initial);
    }
    // The session is joined only once when opening a notification.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);
  useEffect(() => {
    if (!v) return;
    for (const j of v.jobs) {
      if (
        j.stage !== "Asignado" ||
        j.received ||
        seen.current.has(j.id + j.rev)
      )
        continue;
      seen.current.add(j.id + j.rev);
      if (!document.hidden && !initial)
        void new Audio("/tetsu_dispatch.wav").play().catch(() => {});
      void requestLab(
        { role: "driver", action: "seen", job: j.id, lab: v.id, code: v.code },
        token,
      ).catch(() => seen.current.delete(j.id + j.rev));
    }
  }, [v, token, initial]);
  useEffect(() => {
    if (!gps || !current || !lab || !navigator.geolocation) return;
    let live = true,
      last = 0,
      sending = false;
    const base = { lab, code: current, role: "driver" };
    const watch = navigator.geolocation.watchPosition(
      async ({ coords, timestamp }) => {
        if (
          !live ||
          document.hidden ||
          sending ||
          timestamp - last < 950 ||
          coords.accuracy > 65
        )
          return;
        sending = true;
        try {
          const result = await requestLab(
            {
              ...base,
              action: "gps",
              point: { latitude: coords.latitude, longitude: coords.longitude },
              accuracy: coords.accuracy,
              at: new Date(timestamp).toISOString(),
            },
            token,
          );
          if (live && result.recorded) {
            last = timestamp;
            say("GPS enviado · ±" + Math.round(coords.accuracy) + " m");
          }
        } catch {
          if (live) say("GPS sin confirmar");
        } finally {
          sending = false;
        }
      },
      () => {
        if (live) {
          say("Revisa los permisos de ubicación.");
          toggle(false);
          void requestLab({ ...base, action: "denied" }, token).catch(() => {});
        }
      },
      { enableHighAccuracy: true },
    );
    return () => {
      live = false;
      navigator.geolocation.clearWatch(watch);
    };
  }, [gps, current, lab, token]);
  return (
    <>
      <LocationPermission key={current ?? "inicio"} hint={current ? "GPS de prueba con la app visible" : "Solo comprueba el permiso"} onGranted={current ? () => toggle(true) : undefined} />
      <section>
        <strong>PRUEBA · {current}</strong>
        {v&&<nav className={styles.tabs} aria-label="Reparto de prueba">{([["Pedidos",Bike],["Mi ruta",Route],["Historial",History],["Perfil",UserRound]] as const).map(([label,Icon],i)=><button key={label} aria-pressed={tab===i} onClick={()=>select(i)}><Icon size={19}/>{label}</button>)}</nav>}
        {!v&&<p>Al entrar compartes GPS mientras la app esté visible.</p>}
        {(!v||tab===3||!v.drivers[v.me??""]?.alerts)&&<button disabled={busy} onClick={async()=>{if(await activateAlerts()&&current)await join(current)}}>Activar avisos</button>}
        <small role="status">{pushInfo}</small>
        {error && <p role="alert">{error}</p>}
        {note && <p>{note}</p>}
        {!v ? (
          <>
            <input
              aria-label="Código de sesión"
              placeholder="Código de 6 dígitos"
              value={code}
              inputMode="numeric"
              maxLength={6}
              onChange={(e) => type(e.target.value)}
            />
            <button
              disabled={busy || !/^\d{6}$/.test(code)}
              onClick={() => join(code)}
            >
              Entrar
            </button>
            <div hidden id="read-lab-qr" />
            <input
              hidden
              ref={scanner}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                try {
                  const { Html5Qrcode } = await import("html5-qrcode");
                  const reader = new Html5Qrcode("read-lab-qr");
                  const link = new URL(await reader.scanFile(file, false));
                  const code = link.hash.slice(1).split(".")[0];
                  if (
                    link.origin !== location.origin ||
                    link.pathname !== "/ensayo" ||
                    !/^\d{6}$/.test(code)
                  )
                    throw Error();
                  type(code);
                  await join(code);
                } catch {
                  say("No se reconoció el QR. Ingresa los seis dígitos.");
                }
              }}
            />
            <button onClick={() => scanner.current?.click()}>
              Leer QR con la cámara
            </button>
          </>
        ) : tab===3 ? (
          <>
            <button
              onClick={() => {
                if (gps) {
                  void run("off");
                  say("GPS detenido");
                }
                toggle(!gps);
              }}
            >
              {gps
                ? "Detener GPS de ensayo"
                : "Compartir GPS con la app visible"}
            </button>
            <button
              onClick={async () => {
                try {
                  await new Audio("/tetsu_dispatch.wav").play();
                  setTimeout(() => {
                    if (confirm("¿Escuchaste el sonido?")) void run("sound");
                  }, 1100);
                } catch {
                  say("Audio bloqueado");
                }
              }}
            >
              Probar sonido
            </button>
            <button disabled={busy} onClick={() => run("reconnect")}>
              Comprobar conexión
            </button>
          </>
        ):<small>{gps?"GPS de ensayo · app visible":"GPS detenido"}</small>}
        {(!v||tab===3)&&<button
          onClick={async () => {
            toggle(false);
            if (v) await run("leave");
            exit();
          }}
        >
          Salir de la prueba
        </button>}
        {v&&tab===3&&<label>Celular autorizado de prueba<input type="tel" value={phone} onChange={e=>change(e.target.value)}/>Llamadas y mensajes reales. El número solo se usa en esta sesión.</label>}
      </section>
      {v && tab!==3&&!jobs?.length && <section>{tab===2?"Sin entregas finalizadas":"Esperando pedidos…"}</section>}
      {v&&jobs?.map((j) => (
        <section key={j.id}>
          <strong>
            PRUEBA-{j.number} · {j.stage}
          </strong>
          <p>
            {j.qty} × {j.name} · {j.address}
          </p>
          {["Asignado", "Listo"].includes(j.stage) && (
            <button disabled={busy} onClick={() => act("accept", j)}>
              Aceptar
            </button>
          )}
          {j.stage === "Aceptado" && (
            <button disabled={busy} onClick={() => act("depart", j)}>
              En camino
            </button>
          )}
          {j.stage === "En camino" && (
            <button disabled={busy} onClick={() => act("deliver", j)}>
              Pedido entregado
            </button>
          )}
          {j.driver && !["Cancelado", "Entregado"].includes(j.stage) && (
            <>
              <button
                type="button"
                className={styles.routeToggle}
                aria-label={route?.job === j.id ? "Ocultar ruta" : "Ver ruta"}
                aria-pressed={route?.job === j.id}
                disabled={busy && route?.job !== j.id}
                onClick={() => route?.job === j.id ? hideRoute() : act("route", j)}
              >
                <Navigation size={20} fill={route?.job === j.id ? "currentColor" : "none"} />
              </button>
              {links?<div className={styles.contacts}><a href={links.tel}><Phone size={18}/>Llamar</a><a href={links.message}><MessageCircle size={18}/>WhatsApp</a><a href={links.location}><MapPin size={18}/>Pedir ubicación</a></div>:<button onClick={()=>select(3)}>Elegir teléfono de prueba</button>}
              {route?.job === j.id && (
                <>
                  <p>
                    {(route.distanceMeters / 1000).toFixed(1)} km ·{" "}
                    {Math.ceil(route.durationSeconds / 60)} min
                  </p>
                  <LabMap
                    point={j.destination}
                    path={route.path}
                    center={v.positions[0]?.point}
                  />
                </>
              )}
            </>
          )}
        </section>
      ))}
    </>
  );
}
