"use client";
import { useState, useRef, useEffect } from "react";
import {bogotaDate} from "../features/delivery/history-page";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requestLab, useLab } from "@/features/delivery/use-lab";
import {contact} from "@/features/delivery/logistics";
import styles from "@/features/delivery/reparto.module.css";
import {Bike,Route,History,UserRound,Phone,MapPin,MessageCircle,Navigation,Bell,Package,QrCode,Volume2,Wifi,LogOut} from "lucide-react";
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
  const [alertFeedback, setAlertFeedback] = useState("");
  const [gpsInfo, setGpsInfo] = useState("");
  const links=contact(phone,"Cliente de prueba",v?.drivers[v.me??""]?.name??"Repartidor");
  const filtered=v?.jobs.filter(j=>tab===2?["Entregado","Cancelado"].includes(j.stage):tab===1?!!j.driver&&!["Entregado","Cancelado"].includes(j.stage):tab===0&&!["Entregado","Cancelado"].includes(j.stage));
  const [day,setDay]=useState(""),[offset,skip]=useState(0);
  const dateOf=(job:{finishedAt?:string;created:string})=>job.finishedAt||job.created?bogotaDate(new Date(job.finishedAt||job.created)):"Sin fecha";
  const days=tab===2?[...new Set(filtered?.map(dateOf))].sort().reverse():[];
  const currentDay=days.includes(day)?day:days[0];
  const matches=tab===2?filtered?.filter(j=>dateOf(j)===currentDay):filtered;
  const start=offset<(matches?.length??0)?offset:0;
  const jobs=tab===2?matches?.slice(start,start+10):matches;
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
    if (await run("join", { code: value, device })) {
      setAlertFeedback(device ? "" : "Vincula los avisos a esta sesión desde este dispositivo.");
      if (!current && !initial) toggle(true);
    }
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
            setGpsInfo("GPS enviado · ±" + Math.round(coords.accuracy) + " m");
          }
        } catch {
          if (live) setGpsInfo("GPS sin confirmar");
        } finally {
          sending = false;
        }
      },
      () => {
        if (live) {
          setGpsInfo("Revisa los permisos de ubicación.");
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
  const driver = v?.drivers[v.me ?? ""];
  const alerts = !!driver?.alerts;
  const profile = tab === 3;
  const title = ["Pedidos", "Mi ruta", "Historial", "Perfil"][tab];

  return (
    <div className={styles.lab}>
      {v && (
        <nav className={styles.tabs} aria-label="Reparto de prueba">
          {([["Pedidos",Bike],["Mi ruta",Route],["Historial",History],["Perfil",UserRound]] as const)
            .map(([label, Icon], i) => (
              <button key={label} aria-pressed={tab === i} onClick={() => select(i)}>
                <Icon size={20} />{label}
              </button>
            ))}
        </nav>
      )}
      <section className={styles.card}>
        <header className={styles.labRow}>
          <span className={styles.eyebrow}>Modo de prueba</span>
          {current && <span className={styles.labCode}>Sesión {current}</span>}
        </header>
        <h1>{!v ? "Unirme a una prueba" : profile ? driver?.name || "Mi perfil" : title}</h1>
        {v && <div className={styles.labSignals}>
          <span data-active={gps}><MapPin />{gps ? "GPS activo" : "GPS detenido"}</span>
          <span data-active={alerts}><Bell />{alerts ? "Avisos activos" : "Avisos sin vincular"}</span>
        </div>}
        <LocationPermission key={current ?? "inicio"}
          hint={current ? "El GPS de prueba requiere la app visible." : "Solo comprueba el permiso"}
          onGranted={current ? () => { setGpsInfo("Buscando señal GPS…"); toggle(true); } : undefined} />
        {gpsInfo && <small>{gpsInfo}</small>}
        {note && <small role="status">{note}</small>}
        {(!alerts || profile) && (
          <button className={styles.btnSoft} disabled={busy} onClick={async () => {
            setAlertFeedback("");
            if (await activateAlerts() && current) await join(current);
          }}>
            <Bell size={17} />{alerts ? "Comprobar avisos" : "Activar avisos"}
          </button>
        )}
        {(alertFeedback || pushInfo) && (!v || profile || !alerts) && (
          <small role="status">{alertFeedback || pushInfo}</small>
        )}
        {error && <p role="alert">{error}</p>}
      </section>

      {!v && (
        <section className={styles.card}>
          <h2>Código de sesión</h2><small>Prueba aislada · Sin cambios en caja ni inventario</small>
            <input
              aria-label="Código de sesión" style={{textAlign:"center",letterSpacing:code?6:0}}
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
            <button className={styles.btnSoft} onClick={() => scanner.current?.click()}>
              <QrCode size={18} /> Leer QR con la cámara
            </button>
        </section>
      )}

      {v && profile && (
        <>
          <section className={styles.card}>
            <h2>Contacto de prueba</h2>
            <label>Celular autorizado
              <input value={phone} type="tel" inputMode="tel" autoComplete="off"
                placeholder="Número de celular" onChange={e => change(e.target.value)} />
            </label>
            <small>{phone && !links ? "Revisa el número colombiano. " : ""}
              Las llamadas y los mensajes son reales. El número solo se usa en esta sesión.
            </small>
            {links && <button className={styles.btnSoft} onClick={() => select(0)}>Volver a pedidos</button>}
          </section>
          <section className={styles.card}>
            <h2>Herramientas de prueba</h2>
            <div className={styles.labTools}>
              {gps && <button onClick={() => {
                toggle(false);
                setGpsInfo("");
                void run("off");
              }}><MapPin />Detener GPS</button>}
              <button onClick={async () => {
                try {
                  await new Audio("/tetsu_dispatch.wav").play();
                  setTimeout(() => {
                    if (confirm("¿Escuchaste el sonido?")) void run("sound");
                  }, 1100);
                } catch {
                  say("Audio bloqueado");
                }
              }}><Volume2 />Probar sonido</button>
              <button disabled={busy} onClick={() => run("reconnect")}>
                <Wifi />Comprobar conexión
              </button>
            </div>
          </section>
        </>
      )}
      {(!v || profile) && (
        <button className={styles.labLeave} disabled={busy} onClick={async () => {
          toggle(false);
          if (v) await run("leave");
          exit();
        }}>
          <LogOut size={18} />Salir de la prueba
        </button>
      )}
      {tab===2&&!!matches?.length&&<section className={styles.card}>
 <select aria-label="Día de prueba" value={currentDay} onChange={e=>{setDay(e.target.value);skip(0)}}>{days.map(d=><option key={d}>{d}</option>)}</select>
 <h3>{matches.length} finalizados · {matches.filter(j=>j.stage==="Entregado").length} entregados</h3>
 {start>0&&<button className={styles.btnSoft} onClick={()=>skip(start-10)}>Anterior</button>}
 {start+10<matches.length&&<button className={styles.btnSoft} onClick={()=>skip(start+10)}>Siguientes 10</button>}
 </section>}
 {v && !profile && !jobs?.length && (
        <section className={styles.card}>
          <div className={styles.empty}>
            <Package size={26} />
            <b>{tab === 2 ? "Sin entregas finalizadas" : tab === 1 ? "Sin rutas asignadas" : "Esperando pedidos…"}</b>
          </div>
        </section>
      )}
      {v && jobs?.map(j => {
        const visible = route?.job === j.id;
        const canContact = j.driver && !["Cancelado", "Entregado"].includes(j.stage);
        const next = j.stage === "Aceptado" ? "depart" : j.stage === "En camino" ? "deliver" :
          ["Asignado","Listo"].includes(j.stage) ? "accept" : null;
        return (
          <article key={j.id} className={styles.card}>
            <header className={styles.labRow}>
              <h2>Pedido #{j.number}</h2>
              <span className={styles.labStage} data-stage={j.stage}>{j.stage}</span>
            </header>
{j.stage!=="Cancelado"&&<progress aria-label="Avance de la entrega" max={4} value={j.stage==="Entregado"?4:j.stage==="En camino"?3:j.stage==="Aceptado"?2:1}/>}
             <div className={styles.labDetail}><Package />{j.qty} × {j.name}</div>
            <div className={styles.labDetail}><MapPin />{j.address}</div>
            {canContact && (
              <>
                {visible && route && (
                  <div className={styles.labMap}>
                    <strong>{(route.distanceMeters / 1000).toFixed(1)} km · {Math.ceil(route.durationSeconds / 60)} min</strong>
                    <LabMap point={j.destination} path={route.path} center={v.positions[0]?.point} />
                  </div>
                )}
                <div className={styles.labContact}>
                  <div className={styles.labDetail}><UserRound /><strong>Cliente de prueba</strong></div>
                  <div className={styles.labIcons}>
                    <button type="button" className={styles.routeToggle}
                      aria-label={visible ? "Ocultar ruta" : "Ver ruta"} aria-pressed={visible}
                      disabled={busy && !visible} onClick={() => visible ? hideRoute() : act("route",j)}>
                      <Navigation size={20} fill={visible ? "currentColor" : "none"} />
                    </button>
                    {links ? (
                      <>
                        <a href={links.tel} aria-label="Llamar"><Phone /></a>
                        <a href={links.message} aria-label="WhatsApp"><MessageCircle /></a>
                        <a href={links.location} aria-label="Pedir ubicación"><MapPin /></a>
                      </>
                    ) : (
                      <button className={styles.labPhone} onClick={() => select(3)}>
                        <Phone size={17} />Elegir teléfono de prueba
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
            {next && <button className={styles.btnPrimary} disabled={busy} onClick={() => act(next, j)}>
              {next === "depart" ? "En camino" : next === "deliver" ? "Pedido entregado" : "Aceptar pedido"}
            </button>}
          </article>
        );
      })}
    </div>
  );
}
