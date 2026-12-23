import {legacyPage,bogotaDate} from "@/features/delivery/history-page";
import { DriverLab } from "@/components/driver-lab";
import { LocationPermission } from "@/components/location-permission";
import { requestLab } from "@/features/delivery/use-lab";
import { StreetMap } from "@/components/street-map";
import type { DeliveryPoint } from "@/components/delivery-point-map";
import {
  Phone,
  MessageCircle,
  MapPin,
  Bike,
  Route,
  History as Clock,
  UserRound,
  Bell,
  LogOut,
  FlaskConical,
  RefreshCw,
  Navigation,
  Wallet,
  Power,
  PackageCheck,
} from "lucide-react";
import Head from "next/head";
import Image from "next/image";
import { useEffect, useState, useRef, useCallback } from "react";
import { createClient, type Session } from "@supabase/supabase-js";
import styles from "@/features/delivery/reparto.module.css";

const realtime = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  {
    global: {
      fetch: (input, init) => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);
        return fetch(input, { ...init, signal: controller.signal }).finally(
          () => clearTimeout(timeout),
        );
      },
    },
    auth: { storageKey: "tetsu-reparto", detectSessionInUrl: false },
  },
);
const auth = realtime.auth;

type Driver = {
  tracking: boolean;
  name: string;
  available: boolean;
  dispatch_enabled: boolean;
};
type Job = { destination?:DeliveryPoint;
 items?:{quantity:number;product_name:string}[];total?:number;transfer_amount?:number;
  contact?: { tel: string; message: string; location: string };
  received_at?: string;
  accepted_at?: string;
  duration_seconds?: number;
  id: string;
  version: number;
  order_number: number;
  rate: number;
  neighborhood: string | null;
  address?: string;
  address_notes?: string; // casa, apto, referencias ("portón negro, frente a la tienda")
  customer_phone?: string;
  customer_name?: string;
  order_status: string;
  payment_method?: string;
  cash_to_collect?: number | null;
  delivered_at?: string;
  pending_cash?: boolean;
};
const money = (n: number) => "$ " + n.toLocaleString("es-CO");
const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

/** La clave VAPID llega en base64url; el navegador la necesita como bytes. */
function vapidKey(key: string) {
  const padded = (key + "=".repeat((4 - (key.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  // Una clave pública VAPID válida mide 65 bytes y empieza por 0x04 ("B…" en texto).
  if (bytes.length !== 65 || bytes[0] !== 4)
    throw new Error(
      "la clave pública VAPID no es válida (NEXT_PUBLIC_DELIVERY_VAPID_KEY debe ser la Public Key, ~87 caracteres y empezar por B)",
    );
  return bytes;
}

function matchesKey(sub:PushSubscription,key:string){
  const raw=sub.options.applicationServerKey;
  if(!raw)return true;
  const expected=vapidKey(key);
  return raw.byteLength===expected.length && new Uint8Array(raw).every((v,i)=>v===expected[i]);
}

async function api<T>(token: string, path: string, body?: object): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch("/api/v1/driver/" + path, {
      method: body ? (path === "availability" ? "PATCH" : "POST") : "GET",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: controller.signal,
      redirect: "error",
    });
    const json = await res.json();
    if (!res.ok || !json.success)
      throw new Error(json.error?.message || "Revisa tu turno.");
    return json.data;
  } finally {
    clearTimeout(timer);
  }
}

function Tracking({job,token,preview}:{job:Job;token:string;preview:(p:DeliveryPoint)=>void}) {
  const [enabled, setEnabled] = useState(true);
  const [retry, restart] = useState(0);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!enabled || !navigator.geolocation) return;
    let last = 0;
    let live = true,
      sending = false;
    const fail = (message: string) => {
      if (live) {
        setEnabled(false);
        setNote(message);
      }
    };
    function locate() {
      if (document.hidden || sending || !live) return;
      sending = true;
      navigator.geolocation.getCurrentPosition(
        async ({ coords, timestamp }) => {
          try {
            if (!live || document.hidden) return;
            if (
              timestamp - last <
              (job.id === "shift"
                ? 30000
                : coords.speed !== null && coords.speed < 1
                  ? 15000
                  : 950)
            )
              return;
            if (coords.accuracy > 65) {
              setNote("Buscando mejor precisión…");
              return;
            }
            const result = await api<{ recorded: boolean }>(
              token,
              "deliveries/" + job.id + "/location",
              {
                latitude: coords.latitude,
                longitude: coords.longitude,
                accuracy: coords.accuracy,
                speed:
                  coords.speed !== null && coords.speed >= 0
                    ? coords.speed
                    : undefined,
                heading:
                  coords.heading !== null &&
                    coords.heading >= 0 &&
                    coords.heading < 360
                    ? coords.heading
                    : undefined,
                capturedAt: new Date(timestamp).toISOString(),
                version: job.version,
              },
            );
            if (live&&result.recorded){last=timestamp;if(job.id==="shift")preview({latitude:coords.latitude,longitude:coords.longitude});}
            if (live)
              setNote(
                result.recorded
                  ? "Ubicación enviada · " + new Date().toLocaleTimeString()
                  : "Ubicación sin confirmar",
              );
          } catch (e) {
            if (live)
              setNote(
                e instanceof Error ? e.message : "Sin red · Reintentando",
              );
          } finally {
            sending = false;
          }
        },
        (error) => {
          sending = false;
          if (!live || document.hidden) return;
          if (error.code === 1) fail("GPS bloqueado. Revisa el permiso de ubicación.");
          else setNote("Buscando señal GPS…");
        },
        { timeout: 10000, enableHighAccuracy: true },
      );
    }
    locate();
    document.addEventListener("visibilitychange", locate);
    window.addEventListener("online", locate);
    const timer = setInterval(locate, job.id === "shift" ? 30000 : 1000);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", locate);
      window.removeEventListener("online", locate);
      clearInterval(timer);
    };
  }, [enabled, job.id, job.version, token, retry,preview]);
  return (
    <>
      <LocationPermission hint="GPS de turno · Mantén la app visible" onGranted={() => {
        setNote("");
        setEnabled(true);
        restart(n => n + 1);
      }} />
      {note && (
        <small role="status" style={{ width: "100%" }}>
          {note} · El GPS funciona con la app visible y se pausa al abrir otra
          app.
        </small>
      )}
    </>
  );
}

function RideMap({ job, token }: { job: Job; token: string }) {
  type Route = {
    pickupAddress: string;
    origin?: DeliveryPoint;
    destination?: DeliveryPoint;
    navigationUrl?: string;
    warning?: string;
    distanceMeters?: number;
    durationSeconds?: number;
    path?: [number, number][];
    provider?: string;
    precision?: "exact" | "street" | "approx";
  };
  const [route, setRoute] = useState<Route>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const endpoint = "deliveries/" + job.id + "/route";
  useEffect(() => {
    let live = true;
    api<Route>(token, endpoint)
      .then((r) => {
        if (live) setRoute(r);
      })
      .catch(() => {
        if (live) setNote("Revisa la conexión para cargar el mapa.");
      });
    return () => {
      live = false;
    };
  }, [endpoint, token]);
  const dest = route?.destination;
  const address = encodeURIComponent(job.address + ", Valledupar, Colombia");
  return (
    <>
      {route?.pickupAddress && (
        <div className={styles.row}>
          <MapPin size={16} />
          <small>Recogida · {route.pickupAddress}</small>
        </div>
      )}
      {route && route.precision === "approx" && (
        <p className={styles.cash}>
          <MapPin size={20} />
          Ubicación aproximada (solo barrio). Pide el pin al cliente con
          “Pedir ubicación” antes de salir.
        </p>
      )}
      {dest && (
        <>
          <div className={styles.mapBox}>
            <StreetMap point={dest} center={route?.origin} path={route?.path} />
          </div>
          {route?.path && (
            <div className={styles.routeStats}>
              <Navigation size={16} />
              <strong>
                {((route.distanceMeters ?? 0) / 1000).toFixed(1)} km ·{" "}
                {Math.ceil((route.durationSeconds ?? 0) / 60)} min
              </strong>
              <small>{route.provider}</small>
            </div>
          )}
          <small>
            El cálculo comparte solo las coordenadas con el servicio de rutas.
          </small>
          <button
            className={styles.btnSoft}
            disabled={busy}
            onClick={() => {
              if (!navigator.geolocation) {
                setNote("GPS no disponible");
                return;
              }
              setBusy(true);
              setNote("");
              navigator.geolocation.getCurrentPosition(
                async (p) => {
                  try {
                    setRoute(
                      await api<Route>(token, endpoint, {
                        latitude: p.coords.latitude,
                        longitude: p.coords.longitude,
                      }),
                    );
                  } catch {
                    setNote(
                      "No se pudo calcular el recorrido. Usa el navegador.",
                    );
                  } finally {
                    setBusy(false);
                  }
                },
                () => {
                  setBusy(false);
                  setNote("Permite el GPS para calcular el recorrido.");
                },
                { enableHighAccuracy: true, timeout: 10000 },
              );
            }}
          >
            <Route size={18} />
            {busy ? "Calculando…" : "Trazar desde mi GPS"}
          </button>
        </>
      )}
      {(note || route?.warning) && (
        <small role="status">{note || route?.warning}</small>
      )}
      <div className={styles.actions}>
        <a
          href={
            route?.navigationUrl ||
            "https://www.google.com/maps/dir/?api=1&destination=" + address
          }
        >
          Google Maps ↗
        </a>
        <a
          href={
            "https://maps.apple.com/?dirflg=d&daddr=" +
            (dest ? dest.latitude + "," + dest.longitude : address)
          }
        >
          Apple Maps ↗
        </a>
      </div>
    </>
  );
}
function Change({due}:{due:number}) {
  const [paid,setPaid]=useState("");
  const diff=Number(paid)-due;
  return <details className={styles.change}>
    <summary>Cobrar en efectivo · {money(due)}</summary>
    <label>¿Con cuánto paga?
      <input inputMode="numeric" value={paid} placeholder="Pesos sin puntos" onChange={e=>setPaid(e.target.value.replace(/\D/g,"").slice(0,9))}/>
    </label>
    <div className={styles.actions}>
      {[due,...[20000,50000,100000].filter(v=>v>due)].map(v=><button key={v} className={styles.btnSoft} onClick={()=>setPaid(String(v))}>{v===due?"Exacto":money(v)}</button>)}
    </div>
    {paid&&<small>Recibido · {money(Number(paid))}</small>}<output>{paid && (diff<0?"Faltan ":"Devolver ")+money(Math.abs(diff))}</output>
  </details>
}

function Earnings({daily}:{daily:Record<string,number>}) {
  const [selected,choose]=useState<number|null>(null);
  const fmt=new Intl.DateTimeFormat("es-CO",{timeZone:"America/Bogota",day:"numeric",month:"short",year:"numeric"});
  const days=Array.from({length:7},(_,i)=>{
    const date=new Date(Date.now()-(6-i)*86400000);
    return {date,label:fmt.format(date),value:daily[bogotaDate(date)]??0};
  });
  const peak=Math.max(1,...days.map(d=>d.value));
  return <div className={styles.earnings}>
    <span>{selected===null?"Tarifas · últimos 7 días":days[selected].label}</span>
    <strong>{money(selected===null?days.reduce((s,d)=>s+d.value,0):days[selected].value)}</strong>
    <div>{days.map((d,i)=><button key={d.label} aria-label={d.label+" · "+money(d.value)} aria-pressed={selected===i} onClick={()=>choose(i===selected?null:i)}>
      <i style={{height:3+d.value/peak*45}}/>{d.date.toLocaleDateString("es-CO",{weekday:"short",timeZone:"America/Bogota"})}
    </button>)}</div>

  </div>
}

function History({ token }: { token: string }) {
  type Page={rows:Job[],count:number,total:number,daily:Record<string,number>,limited:boolean};
 const [data,set]=useState<Page>(),[q,search]=useState(""),[day,date]=useState(""),[page,go]=useState(0),[state,filter]=useState("all"),[retry,reload]=useState(0),[error,fail]=useState(false);
 useEffect(()=>{
 let live=true;
 set(undefined);fail(false);
 const timer=setTimeout(async()=>{
 try{
 const result=await api<Page|Job[]>(token,"deliveries/history?"+new URLSearchParams({q,day,page:String(page),state}));
 if(live)set(Array.isArray(result)?legacyPage(result,{page,day,search:q.trim().toLowerCase(),state}):result);
 }catch{if(live)fail(true)}
 },220);
 return ()=>{live=false;clearTimeout(timer)}
 },[token,q,day,page,state,retry]);
 return <section className={styles.archive}>
 <h2>Historial</h2>
 <input type="search" aria-label="Número o barrio" placeholder="Número o barrio" maxLength={90} value={q} onChange={e=>{search(e.target.value);go(0)}}/>
 <div className={styles.actions}>
 <input aria-label="Día de entrega" type="date" value={day} onChange={e=>{date(e.target.value);go(0)}}/>
 <select aria-label="Estado de caja" value={state} onChange={e=>{filter(e.target.value);go(0)}}><option value="all">Todas</option><option value="done">Entregadas sin pendiente</option><option value="pending">Pendientes de caja</option></select>
 <button className={styles.btnSoft} onClick={()=>{date("");search("");filter("all");go(0);reload(retry+1)}}>Restablecer</button></div>
 {error?<button className={styles.btnSoft} onClick={()=>reload(retry+1)}>Error al consultar · Reintentar</button>:!data?<p>Consultando entregas…</p>:<>
 <details className={styles.change}><summary>{data.count} entregas · {money(data.total)} en tarifas</summary><Earnings daily={data.daily}/></details>
 {data.limited&&<small>Consulta limitada a las últimas 50 entregas.</small>}
 {!data.rows.length&&<p>Sin entregas para esta consulta.</p>}
           {data.rows.map((j) => (
            <article className={styles.entry} key={j.id}>
              <div className={styles.entryHead}>
                <b>
                  #{j.order_number} · {j.neighborhood || "Domicilio"}
                </b>
                <span
                  className={cx(styles.badge, j.pending_cash && styles.badgeWarn)}
                >
                  {j.pending_cash ? "Pendiente de caja" : "Entregado"}
                </span>
              </div>
              <small>
                {j.delivered_at &&
                  new Date(j.delivered_at).toLocaleString("es-CO", {
                    timeZone: "America/Bogota",
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}{" "}
                · {j.payment_method}{" "}
                {j.duration_seconds != null &&
                  " · " + Math.ceil(j.duration_seconds / 60) + " min en ruta"}
              </small>
              <strong>{money(j.rate)}</strong>
            </article>))}
 <div className={styles.actions}>
 {page>0&&<button className={styles.btnSoft} onClick={()=>go(page-1)}>Anterior</button>}
 {data.count>10&&<small>{page+1} de {Math.ceil(data.count/10)}</small>}
 {(page+1)*10<data.count&&<button className={styles.btnSoft} onClick={()=>go(page+1)}>Siguientes 10</button>}
 </div></>}
 </section>
}

function Shift({ session }: { session: Session }) {
 const [fix,preview]=useState<DeliveryPoint>();

  const token = session.access_token;
  const [lab, enterLab] = useState<string | null>(null);
  const [view, setView] = useState<{
    driver: Driver;
    assigned: Job[];
    jobs: Job[];
  }>();
  const [tab, setTab] = useState(0);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, select] = useState("");
  const [connected, online] = useState(false);
  const [pushInfo, inform] = useState("");
  const [pushOn, setPushOn] = useState(true); // true por defecto para no parpadear el aviso
  async function activateAlerts() {
    try {
      const key = process.env.NEXT_PUBLIC_DELIVERY_VAPID_KEY;
      if (!key) {
        inform("Falta configurar la clave web de avisos.");
        return;
      }
      if (!("PushManager" in window) || !("Notification" in window))
        throw new Error(
          "este navegador no admite avisos (en iPhone hay que abrir la app desde el ícono de inicio)",
        );
      if ((await Notification.requestPermission()) !== "granted") {
        inform("Permite notificaciones en los ajustes del dispositivo.");
        return;
      }
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<never>((_, reject) =>
          setTimeout(
            () =>
              reject(
                new Error(
                  "el service worker no está activo (revisa que /reparto-sw.js exista)",
                ),
              ),
            8000,
          ),
        ),
      ]);
      let previous=await reg.pushManager.getSubscription();
      if(previous&&!matchesKey(previous,key)){
        await previous.unsubscribe();
        previous=null;
      }
      const sub =
        previous ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: vapidKey(key),
        }));
      await api(token, "devices", {
        platform: "web",
        subscription: sub.toJSON(),
      });
      setPushOn(true);
      inform("Avisos activados en este dispositivo.");
      return true;
    } catch (e) {
      // Muestra la causa real para poder corregirla.
      const why = e instanceof Error ? e.name + ": " + e.message : "";
      inform("No se pudieron activar los avisos" + (why ? " · " + why : "") + ".");
    }
  }
  const seen = useRef(new Set<string>());
  const [sync, resync] = useState(0);
  const target = useRef("");
  useEffect(() => {
    function go(id: string) {
      target.current = id;
      select(id);
      setTab(id ? 1 : 0);
      if (id) seen.current.add(id);
      resync((v) => v + 1);
    }
    function handleLab(code: string, notice: string, open: boolean) {
      void auth
        .getSession()
        .then(({ data }) =>
          requestLab(
            { role: "driver", action: "ack", code, notice },
            data.session?.access_token,
          ),
        )
        .catch(() => { });
      if (open) enterLab(code);
    }
    const id = location.hash.slice(1);
    const match = /^lab-(\d{6})-([a-f0-9-]{36})$/.exec(id);
    if (match) {
      history.replaceState(null, "", "/reparto");
      handleLab(match[1], match[2], true);
    }
    if (/^[a-f0-9-]{36}$/.test(id)) {
      history.replaceState(null, "", "/reparto");
      go(id);
    }
    function receive(e: MessageEvent) {
      if (e.data?.lab) {
        handleLab(e.data.lab, e.data.notice, !!e.data.open);
        return;
      }
      if (typeof e.data?.delivery === "string") go(e.data.delivery);
      else resync((v) => v + 1);
    }
    navigator.serviceWorker?.addEventListener("message", receive);
    return () =>
      navigator.serviceWorker?.removeEventListener("message", receive);
  }, []);
  const audio = useRef<HTMLAudioElement | null>(null);

  const running = useRef(false);
  const dirty = useRef(false);

  const [receipt,confirmReceipt]=useState<Job>();
  const refresh = useCallback(
    async (action?: string, body?: object,completed?:Job) => {
      if (running.current) {
        dirty.current = true;
        return;
      }
      running.current = true;
      setBusy(true);
      try {
        if (action) await api(token, action, body);
        const { driver, assigned, offers } = await api<{
          driver: Driver;
          assigned: Job[];
          offers: Job[];
        }>(token, "shift", {});
        setView({ driver, assigned, jobs: offers });
        const incoming = assigned.filter(
          (j) => !j.received_at && !j.accepted_at,
        );
        const fresh = [...incoming, ...offers].filter(
          (j) => !seen.current.has(j.id),
        );
        if (fresh.length) {
          for (const j of fresh) seen.current.add(j.id);
          if (incoming.length && !target.current) {
            select(incoming[0].id);
            setTab(1);
          }
          if (!document.hidden) void audio.current?.play().catch(() => { });
        }
        if (target.current) {
          if (!assigned.some((j) => j.id === target.current)) setTab(0);
          target.current = "";
        }
        if (incoming.length)
          void api(token, "received", { ids: incoming.map((j) => j.id) }).catch(
            () => { },
          );
        if (action?.endsWith("/accept")) select(action.split("/")[1]);
        setMessage("");
        if (action?.endsWith("/accept")) setTab(1);
        if (completed){confirmReceipt(completed); setTab(2);}
      } catch (e) {
        if (action || !(e instanceof TypeError)) setView(undefined);

        setMessage(
          (action ? "Actualiza el turno para comprobar el cambio. " : "") +
          (e instanceof Error && e.name === "Error"
            ? e.message
            : "Sin respuesta del servidor. Revisa tu conexión."),
        );
      } finally {
        running.current = false;
        if (dirty.current) {
          dirty.current = false;
          resync((n) => n + 1);
        }
        setBusy(false);
      }
    },
    [token],
  );
  useEffect(() => {
    const update = () => {
      if (!document.hidden) void refresh();
    };
    const channel = realtime
      .channel("shift-" + session.user.id)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "delivery_signals",
          filter: "user_id=eq." + session.user.id,
        },
        update,
      )
      .subscribe((status) => {
        online(status === "SUBSCRIBED");
        if (status === "SUBSCRIBED") update();
      });
    audio.current = new Audio("/tetsu_dispatch.wav");
    const unlock = () => {
      const player = audio.current;
      if (!player || !player.paused) return;
      player.muted = true;
      void player
        .play()
        .then(() => {
          player.pause();
          player.currentTime = 0;
        })
        .catch(() => { })
        .finally(() => {
          player.muted = false;
        });
    };
    document.addEventListener("click", unlock, { once: true });
    window.addEventListener("online", update);
    const timer = setInterval(update, 20000);
    const start = setTimeout(update, 0);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      clearTimeout(start);
      document.removeEventListener("click", unlock);
      window.removeEventListener("online", update);
      void realtime.removeChannel(channel);
      audio.current?.pause();
      document.removeEventListener("visibilitychange", update);
    };
  }, [refresh, session.user.id]);
  useEffect(() => {
    if (sync) {
      const t = setTimeout(() => void refresh(), 100);
      return () => clearTimeout(t);
    }
  }, [sync, refresh]);
  // ¿Este teléfono ya tiene los avisos activados?
  useEffect(() => {
    if (
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)
    ) {
      const timer=setTimeout(()=>setPushOn(false),0);
      return ()=>clearTimeout(timer);
    }
    void navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then(async(sub)=>{
        const key=process.env.NEXT_PUBLIC_DELIVERY_VAPID_KEY;
        if(!sub||!key||Notification.permission!=="granted"||!matchesKey(sub,key)){setPushOn(false);return;}
        await api(token,"devices",{platform:"web",subscription:sub.toJSON()});
        setPushOn(true);
      })
      .catch(() => setPushOn(false));
  }, [token]);
  const active =
    view?.assigned.find((j) => j.id === selected) ?? view?.assigned[0];
  if (lab !== null && view && !view.driver.available && !active)
    return (
      <DriverLab
        key={lab}
        token={token}
        db={realtime}
        initial={lab}
        activateAlerts={activateAlerts}
        pushInfo={pushInfo}
        exit={() => enterLab(null)}
      />
    );

  const step = !active?.accepted_at
    ? 0
    : active.order_status === "EN_CAMINO"
      ? 2
      : 1;
  const offerCount = view?.jobs.length ?? 0;
  const initials = (view?.driver.name || "R")
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <>
      <nav className={styles.tabs} aria-label="Reparto">
        {(
          [
            ["Pedidos", Bike],
            ["Mi ruta", Route],
            ["Historial", Clock],
            ["Perfil", UserRound],
          ] as const
        ).map(([label, Icon], i) => (
          <button
            key={label}
            aria-pressed={tab === i}
            onClick={() => setTab(i)}
          >
            <Icon size={22} />
            {label}
            {i === 0 && offerCount > 0 && !active && (
              <span className={styles.tabBadge}>{offerCount}</span>
            )}
            {i === 1 && active && <span className={styles.tabBadge}>1</span>}
          </button>
        ))}
      </nav>

      {view?.driver.available && view.driver.tracking ? (
        <Tracking preview={preview} job={active ?? ({ id: "shift", version: 0 } as Job)} token={token} />
      ) : (
        <LocationPermission hint={view?.driver.available ? "Seguimiento pausado por el negocio" : "Solo verifica el permiso. No comparte tu posición."} />
      )}
      {message && (
        <section className={styles.card}>
          <p role="alert">{message}</p>
          <button className={styles.btnGhost} onClick={() => refresh()}>
            <RefreshCw size={16} />
            Reintentar
          </button>
        </section>
      )}
      {!view && !message && (
        <>
          <div className={styles.skeleton} style={{ height: 170 }} />
          <div className={styles.skeleton} />
        </>
      )}
      {view && (
        <>
          <div className={styles.statusBar}>
            <span className={cx(styles.chip, connected && styles.chipLive)}>
              <span className={styles.dot} />
              {connected ? "En vivo" : "Reconectando · actualización periódica"}
            </span>
            {view.assigned.length > 1 && (
              <select
                aria-label="Pedido"
                value={active?.id}
                onChange={(e) => {
                  select(e.target.value);
                  setTab(1);
                }}
              >
                {view.assigned.map((j) => (
                  <option key={j.id} value={j.id}>
                    #{j.order_number} ·{" "}
                    {j.accepted_at ? "Aceptado" : "Por aceptar"}
                  </option>
                ))}
              </select>
            )}
          </div>

{tab===0&&active&&<section className={styles.card}>
 <div className={styles.entryHead}><h2>Pedido #{active.order_number}</h2><span className={styles.tag}>{active.order_status==="EN_CAMINO"?"En camino":active.accepted_at?"Aceptado":"Por aceptar"}</span></div>
 {active.destination&&<div className={styles.preview}><StreetMap point={active.destination}/></div>}
 <h3>{active.address}</h3><p>{active.neighborhood} · Tarifa <b>{money(active.rate)}</b></p>
 <button className={styles.btnPrimary} onClick={()=>setTab(1)}><Route size={18}/>Ver ficha y ruta</button>
 </section>}
 {tab===0&& (<>
 {!active&&<div className={styles.preview}><StreetMap center={view.driver.available&&view.driver.tracking?fix:undefined}/></div>}
 <section className={styles.shiftCard}>
              <span
                className={cx(
                  styles.shiftState,
                  !(view.driver.dispatch_enabled && view.driver.available) &&
                  styles.off,
                )}
              >
                <span className={styles.dot} />
                {view.driver.dispatch_enabled
                  ? view.driver.available
                    ? "DISPONIBLE"
                    : "FUERA DE TURNO"
                  : "DESPACHO PAUSADO"}
              </span>
              <h1>Hola, {view.driver.name}</h1>
              <div className={styles.metrics}>
                <div><b>{view.assigned.length}</b>Asignados</div>
                <div><b>{view.assigned.filter(j=>!j.accepted_at).length}</b>Por aceptar</div>
                <div><b>{offerCount}</b>Disponibles</div>
              </div>
              <div className={styles.actions}>
                <button
                  className={
                    view.driver.available ? styles.btnOff : styles.btnPrimary
                  }
                  disabled={
                    busy ||
                    (!view.driver.dispatch_enabled && !view.driver.available)
                  }
                  onClick={() =>
                    refresh("availability", {
                      available: !view.driver.available,
                    })
                  }
                >
                  <Power size={18} />
                  {view.driver.available ? "Salir del turno" : "Activar turno"}
                </button>
                <button
                  className={styles.btnGhost}
                  disabled={busy}
                  onClick={() => refresh()}
                >
                  <RefreshCw size={16} />
                  Actualizar
                </button>
              </div>
            </section></>
          )}

          {tab === 0 && !pushOn && (
            <section className={styles.card}>
              <div className={styles.row}>
                <Bell size={20} />
                <b>Activa los avisos de pedidos</b>
              </div>
              <p className={styles.muted}>
                Así te suena el teléfono cuando llegue un pedido, aunque tengas
                la app cerrada. En iPhone ábrela desde el ícono de la pantalla
                de inicio.
              </p>
              <button
                className={styles.btnPrimary}
                onClick={async () => {
                  if (await activateAlerts()) setPushOn(true);
                }}
              >
                <Bell size={18} />
                Activar avisos
              </button>
              {pushInfo && <small role="status">{pushInfo}</small>}
            </section>
          )}

          {tab === 3 && (
            <section>
              <div className={styles.profileHead}>
                <div className={styles.avatar}>{initials}</div>
                <div>
                  <h1>{view.driver.name}</h1>
                  <small>
                    {view.driver.available ? "● En turno" : "Fuera de turno"}
                  </small>
                </div>
              </div>
              <div className={styles.menu}>
                <button
                  disabled={!!active || view.driver.available}
                  onClick={() => enterLab("")}
                >
                  <FlaskConical size={20} />
                  {view.driver.available
                    ? "Sal del turno para entrar a pruebas"
                    : active
                      ? "Termina tu entrega antes de probar"
                      : "Modo prueba · ingresar código"}
                </button>
                <button
                  onClick={async () => {
                    if (await activateAlerts()) setPushOn(true);
                  }}
                >
                  <Bell size={20} />
                  {pushOn ? "Avisos activados · volver a registrar" : "Activar avisos de pedidos"}
                </button>
                {pushInfo && <small role="status">{pushInfo}</small>}
                <button
                  onClick={async () => {
                    await api(token, "availability", { available: false });
                    try {
                      const reg =
                        await navigator.serviceWorker?.getRegistration(
                          "/reparto",
                        );
                      await (
                        await reg?.pushManager?.getSubscription()
                      )?.unsubscribe();
                    } catch { }
                    await auth.signOut({ scope: "local" });
                  }}
                >
                  <LogOut size={20} />
                  Cerrar sesión
                </button>
              </div>
            </section>
          )}

          {tab === 0 && (
            <>
{!active && (
                <>
                  <div
                    className={cx(styles.row, styles.between)}
                    style={{ marginTop: 18 }}
                  >
                    <h2>Disponibles</h2>
                    <span className={styles.badge}>{view.jobs.length}</span>
                  </div>
                  {!view.jobs.length && (
                    <div className={styles.empty}>
                      <div className={styles.emptyIcon}>
                        <PackageCheck size={30} />
                      </div>
                      <b>
                        {view.driver.available
                          ? "Sin ofertas por ahora"
                          : "Estás fuera de turno"}
                      </b>
                      <p className={styles.muted}>
                        {view.driver.available
                          ? "Actualizamos cada 20 segundos."
                          : "Activa tu turno para recibir pedidos."}
                      </p>
                    </div>
                  )}
                  {view.jobs.map((j,i) => (
                    <section className={styles.offer} key={j.id}>{i===0&&<small className={styles.tag}>Primero en la lista</small>}
                      <div className={styles.offerTop}>
                        <div>
                          <span className={styles.tag}>
                            PEDIDO #{j.order_number}
                          </span>
                          <h2 style={{ marginTop: 8 }}>
                            {j.neighborhood || "Barrio por confirmar"}
                          </h2>
                        </div>
                        <div>
                          <div className={styles.fee}>{money(j.rate)}</div>
                          <div className={styles.feeLabel}>Tarifa</div>
                        </div>
                      </div>
                      <button
                        className={styles.btnPrimary}
                        disabled={busy}
                        onClick={() =>
                          refresh("deliveries/" + j.id + "/accept", {
                            version: j.version,
                          })
                        }
                      >
                        Lo llevo yo
                      </button>
                    </section>
                  ))}
                </>
              )}
            </>
          )}

          {tab === 1 && !active && (
            <section className={styles.empty}>
              <div className={styles.emptyIcon}>
                <Bike size={30} />
              </div>
              <h2>Sin pedido asignado</h2>
              <button className={styles.btnPrimary} onClick={() => setTab(0)}>
                Ver pedidos
              </button>
            </section>
          )}

          {active && (
            <section hidden={tab !== 1} key={active.id}>
              <div className={styles.card}>
                <div className={styles.stepper}>
                  {["Aceptar", "Salida", "Entrega"].map((s, i) => (
                    <div
                      key={s}
                      className={cx(styles.step, i <= step && styles.stepOn)}
                    >
                      {s}
                    </div>
                  ))}
                </div>
                <div className={cx(styles.row, styles.between)}>
                  <span className={styles.tag}>
                    #{active.order_number} ·{" "}
                    {active.order_status === "EN_CAMINO"
                      ? "EN CAMINO"
                      : "ESPERANDO SALIDA"}
                  </span>
                  <strong style={{ color: "var(--brand-dark)" }}>
                    {money(active.rate)}
                  </strong>
                </div>
                {active.items?.map((item,i)=><p className={styles.labDetail} key={i}>{item.quantity} × {item.product_name}</p>)}
 <h2 className={styles.address}>{active.address}</h2>
                {(active.neighborhood || active.address_notes) && (
                  <p className={styles.muted}>
                    {active.neighborhood}
                    {active.address_notes ? " · " + active.address_notes : ""}
                  </p>
                )}
                <div className={styles.customer}>
                  <div className={styles.avatar}>
                    {(active.customer_name || "C")[0].toUpperCase()}
                  </div>
                  <div>
                    <b>{active.customer_name}</b>
                    <div>
                      <small>{active.payment_method}</small>
                    </div>
                  </div>
                </div>
{active.total!=null&&<div className={styles.entryHead}><b>Total del pedido</b><strong>{money(active.total)}</strong></div>}
 {!!active.transfer_amount&&<small>Transferencia · {money(active.transfer_amount)}</small>}
 <div
                  className={cx(
                    styles.cash,
                    active.cash_to_collect === 0 && styles.cashPaid,
                  )}
                >
                  <Wallet size={20} />
                  {active.cash_to_collect == null
                    ? "Verifica el cobro en caja"
                    : active.cash_to_collect
                      ? "Cobrar " + money(active.cash_to_collect)
                      : "Sin cobro en efectivo"}
                </div>
                {active.accepted_at && !!active.cash_to_collect && <Change key={active.id+":"+active.cash_to_collect} due={active.cash_to_collect}/>}
                {!active.accepted_at && (
                  <button
                    className={styles.btnPrimary}
                    disabled={busy}
                    onClick={() =>
                      refresh("deliveries/" + active.id + "/accept", {
                        version: active.version,
                      })
                    }
                  >
                    Aceptar pedido
                  </button>
                )}
                {active.contact ? (
                  <div className={styles.contacts}>
                    <a href={active.contact.tel}>
                      <Phone size={22} />
                      Llamar
                    </a>
                    <a href={active.contact.message}>
                      <MessageCircle size={22} />
                      WhatsApp
                    </a>
                    <a href={active.contact.location}>
                      <MapPin size={22} />
                      Pedir ubicación
                    </a>
                  </div>
                ) : (
                  <small>
                    Teléfono inválido o ausente · Consulta al negocio.
                  </small>
                )}
              </div>

              <div className={styles.card}>
                <RideMap job={active} token={token} />
              </div>

              <div className={styles.stickyCta}>
                {active.accepted_at && active.order_status === "EN_CAMINO" ? (
                  <button
                    className={styles.done}
                    disabled={busy}
                    onClick={() => {
                      if (
                        confirm(
                          "¿Entregaste el pedido #" +
                          active.order_number +
                          " al cliente?" +
                          (active.payment_method === "TRANSFERENCIA"
                            ? ""
                            : " El recaudo quedará pendiente de confirmación en caja."),
                        )
                      )
                        void refresh("deliveries/" + active.id + "/complete", {
                          version: active.version,
                        },active);
                    }}
                  >
                    <PackageCheck size={22} />
                    Pedido entregado
                  </button>
                ) : (
                  <p className={styles.cash} style={{ marginTop: 12 }}>
                    El negocio debe marcar la salida para habilitar la entrega.
                  </p>
                )}
              </div>
            </section>
          )}

          {tab===2 && (receipt?<article className={styles.receipt}><PackageCheck size={52}/><h2>Pedido #{receipt.order_number} entregado</h2><p>Tarifa · {money(receipt.rate)}</p>{receipt.cash_to_collect==null&&<p>Confirma el recaudo en caja.</p>}<button className={styles.btnPrimary} onClick={()=>confirmReceipt(undefined)}>Ver historial</button></article>:<History token={token}/>)}
        </>
      )}
    </>
  );
}
export default function Reparto() {
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const { data } = auth.onAuthStateChange((_, s) => setSession(s));
    if ("serviceWorker" in navigator)
      void navigator.serviceWorker
        .register("/reparto-sw.js", { scope: "/reparto" })
        .catch(() => { });
    return () => data.subscription.unsubscribe();
  }, []);
  return (
    <div className={styles.shell} data-login={!session} lang="es">
      <Head>
        <title>Tetsu Delivery</title>
        <meta name="robots" content="noindex,nofollow" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover"
        />
        <meta name="theme-color" content="#f7f6f4" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="Tetsu Delivery" />
        <link rel="apple-touch-icon" href="/reparto-180.png" />
        <link rel="manifest" href="/reparto.webmanifest" />
      </Head>
      <main>
        <header className={styles.brand}>
          <Image
            unoptimized
            src="/reparto-180.png"
            width={48}
            height={48}
            alt=""
          />
          Tetsu Delivery
          <span className={styles.brandTag}>REPARTO</span>
        </header>
        {session ? (
          <Shift session={session} key={session.user.id} />
        ) : (
          <>
            <section className={styles.login}>
              <div className={styles.loginHero}>
                <div className={styles.emblem}><Bike size={74} strokeWidth={1.45}/></div>
                <span className={styles.eyebrow}>Valledupar · Reparto</span>
                <h1>Inicia tu turno</h1>
                <p className={styles.muted}>
                  Recibe pedidos, navega y entrega desde un solo lugar.
                </p>
              </div>
              <form
                className={styles.card}
                method="post"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  setBusy(true);
                  setError("");
                  try {
                    const result = await auth.signInWithPassword({
                      email: String(f.get("email")).trim(),
                      password: String(f.get("password")),
                    });
                    if (result.error)
                      setError(
                        "No pudimos iniciar sesión. Verifica tus datos y tu conexión.",
                      );
                  } catch {
                    setError("Revisa tu conexión.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <label>
                  Correo
                  <input
                    type="email"
                    autoComplete="username"
                    name="email"
                    required
                  />
                </label>
                <label>
                  Contraseña
                  <input
                    type="password"
                    autoComplete="current-password"
                    name="password"
                    required
                  />
                </label>
                {error && <p role="alert">{error}</p>}
                <button className={styles.btnPrimary} disabled={busy}>
                  {busy ? "Ingresando…" : "Ingresar"}
                </button>
              </form>
            </section>
            <p className={styles.install}>
              En Safari toca <b>Compartir</b> y elige <b>Agregar a inicio</b>.
              Abre el ícono para iniciar sesión.
            </p>
          </>
        )}
      </main>
    </div>
  );
}
