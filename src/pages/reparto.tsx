import { DriverLab } from "@/components/driver-lab";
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
type Job = {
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
  customer_phone?: string;
  customer_name?: string;
  order_status: string;
  payment_method?: string;
  cash_to_collect?: number | null;
  delivered_at?: string;
  pending_cash?: boolean;
};
const money = (n: number) => "$ " + n.toLocaleString("es-CO");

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

function Tracking({ job, token }: { job: Job; token: string }) {
  const [enabled, setEnabled] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!enabled) return;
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
            if (result.recorded) last = timestamp;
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
        () => fail("Revisa el permiso de ubicación y vuelve a intentarlo."),
        { timeout: 10000, enableHighAccuracy: true },
      );
    }
    locate();
    const timer = setInterval(locate, job.id === "shift" ? 30000 : 1000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [enabled, job.id, job.version, token]);
  return (
    <>
      <button
        onClick={() => {
          setNote("");
          if (enabled)
            void fetch("/api/v1/driver/deliveries/shift/location", {
              method: "DELETE",
              headers: { Authorization: "Bearer " + token },
            }).catch(() => {});
          if (navigator.geolocation) setEnabled(!enabled);
          else setNote("GPS no disponible");
        }}
      >
        {enabled ? "Detener ubicación" : "Compartir ubicación con el negocio"}
      </button>
      <small>
        GPS de turno con la app visible. Se pausa al abrir otra app.
      </small>
      <small role="status">{note}</small>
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
      {route?.pickupAddress && <small>Recogida · {route.pickupAddress}</small>}
      {dest && (
        <>
          <StreetMap point={dest} center={route?.origin} path={route?.path} />
          {route?.path && (
            <strong>
              {((route.distanceMeters ?? 0) / 1000).toFixed(1)} km ·{" "}
              {Math.ceil((route.durationSeconds ?? 0) / 60)} min ·{" "}
              {route.provider}
            </strong>
          )}
          <small>
            El cálculo comparte solo las coordenadas con el servicio de rutas.
          </small>
          <button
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
            {busy ? "Calculando…" : "Trazar desde mi GPS"}
          </button>
        </>
      )}
      <small role="status">{note || route?.warning}</small>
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
function History({ token }: { token: string }) {
  const [jobs, setJobs] = useState<Job[]>();
  const [query, setQuery] = useState("");
  const [day, setDay] = useState("");
  const [error, setError] = useState(false);
  const [tick, reload] = useState(0);
  useEffect(() => {
    let live = true;
    api<Job[]>(token, "deliveries/history")
      .then((rows) => {
        if (live) {
          setJobs(rows);
          setError(false);
        }
      })
      .catch(() => {
        if (live) setError(true);
      });
    return () => {
      live = false;
    };
  }, [token, tick]);
  const filtered = jobs?.filter(
    (j) =>
      (!day ||
        (j.delivered_at &&
          new Date(j.delivered_at).toLocaleDateString("sv-SE", {
            timeZone: "America/Bogota",
          }) === day)) &&
      ("#" + j.order_number + " " + (j.neighborhood || ""))
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <section>
      <small>ÚLTIMAS 50 ENTREGAS</small>
      <h2>Historial</h2>
      <input
        type="search"
        placeholder="Número o barrio"
        aria-label="Buscar pedido"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <input
        type="date"
        aria-label="Día de entrega"
        value={day}
        onChange={(e) => setDay(e.target.value)}
      />
      {error ? (
        <p role="alert">No pudimos actualizar el historial.</p>
      ) : !filtered ? (
        <p>Consultando…</p>
      ) : (
        <>
          <strong>
            {filtered.length} entregas ·{" "}
            {money(filtered.reduce((sum, j) => sum + j.rate, 0))} en tarifas
          </strong>
          {filtered.map((j) => (
            <article className={styles.entry} key={j.id}>
              <b>
                #{j.order_number} · {j.neighborhood || "Domicilio"}
              </b>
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
              {money(j.rate)} ·{" "}
              {j.pending_cash ? "Pendiente de caja" : "Entregado"}
            </article>
          ))}
        </>
      )}
      <button onClick={() => reload(tick + 1)}>Actualizar historial</button>
    </section>
  );
}

function Shift({ session }: { session: Session }) {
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
  async function activateAlerts() {
    try {
      const key = process.env.NEXT_PUBLIC_DELIVERY_VAPID_KEY;
      if (!key || !("PushManager" in window) || !("Notification" in window))
        throw Error();
      if ((await Notification.requestPermission()) !== "granted") {
        inform("Permite notificaciones en los ajustes del dispositivo.");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: key,
        }));
      await api(token, "devices", {
        platform: "web",
        subscription: sub.toJSON(),
      });
      inform("Avisos activados en este dispositivo.");
    } catch {
      inform(
        "No se pudieron activar los avisos. En iPhone abre la app desde la pantalla de inicio.",
      );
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
        .catch(() => {});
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

  const refresh = useCallback(
    async (action?: string, body?: object) => {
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
          if (!document.hidden) void audio.current?.play().catch(() => {});
        }
        if (target.current) {
          if (!assigned.some((j) => j.id === target.current)) setTab(0);
          target.current = "";
        }
        if (incoming.length)
          void api(token, "received", { ids: incoming.map((j) => j.id) }).catch(
            () => {},
          );
        if (action?.endsWith("/accept")) select(action.split("/")[1]);
        setMessage("");
        if (action?.endsWith("/accept")) setTab(1);
        if (action?.endsWith("/complete")) setTab(2);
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
        .catch(() => {})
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
  const active =
    view?.assigned.find((j) => j.id === selected) ?? view?.assigned[0];
  if (lab !== null && !active)
    return (
      <DriverLab
        key={lab}
        token={token}
        db={realtime}
        initial={lab}
        exit={() => enterLab(null)}
      />
    );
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
            <Icon size={20} />
            {label}
          </button>
        ))}
      </nav>
      {message && (
        <section>
          <p role="alert">{message}</p>
          <button onClick={() => refresh()}>Reintentar</button>
        </section>
      )}
      {!view && !message && <section>Consultando turno…</section>}
      {view && (
        <>
          <section style={{ padding: 12 }}>
            <small>
              {connected
                ? "● En vivo"
                : "Reconectando · actualización periódica"}
            </small>
            {view.driver.available && view.driver.tracking && (
              <Tracking
                job={active ?? ({ id: "shift", version: 0 } as Job)}
                token={token}
              />
            )}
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
          </section>
          {(tab === 0 || tab === 3) && (
            <section>
              <small>
                {view.driver.dispatch_enabled
                  ? view.driver.available
                    ? "● DISPONIBLE"
                    : "FUERA DE TURNO"
                  : "DESPACHO PAUSADO"}
              </small>
              <h1>{view.driver.name}</h1>
              <div className={styles.actions}>
                <button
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
                  {view.driver.available ? "Salir del turno" : "Activar turno"}
                </button>
                <button disabled={busy} onClick={() => refresh()}>
                  Actualizar
                </button>
              </div>
              {tab === 3 && (
                <button disabled={!!active} onClick={() => enterLab("")}>
                  {active
                    ? "Termina tu entrega antes de probar"
                    : "Modo prueba · ingresar código"}
                </button>
              )}
              {tab === 3 && process.env.NEXT_PUBLIC_DELIVERY_VAPID_KEY && (
                <>
                  <button onClick={activateAlerts}>
                    Activar avisos de pedidos
                  </button>
                  <small role="status">{pushInfo}</small>
                </>
              )}
              {tab === 3 && (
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
                    } catch {}
                    await auth.signOut({ scope: "local" });
                  }}
                >
                  Cerrar sesión
                </button>
              )}
            </section>
          )}
          {tab === 0 && (
            <>
              {active ? (
                <section>
                  <small>
                    {active.accepted_at ? "ACEPTADO" : "NUEVA ASIGNACIÓN"}
                  </small>
                  <h2>Pedido #{active.order_number}</h2>
                  <button onClick={() => setTab(1)}>Ver mi ruta</button>
                </section>
              ) : (
                <>
                  <h2>Disponibles · {view.jobs.length}</h2>
                  {!view.jobs.length && (
                    <p>
                      {view.driver.available
                        ? "Sin ofertas por ahora. Actualizamos cada 20 segundos."
                        : "Activa tu turno para recibir pedidos."}
                    </p>
                  )}
                  {view.jobs.map((j) => (
                    <section key={j.id}>
                      <small>PEDIDO #{j.order_number}</small>
                      <h2>{j.neighborhood || "Barrio por confirmar"}</h2>
                      <strong>Tarifa · {money(j.rate)}</strong>
                      <button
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
            <section>
              <h2>Sin pedido asignado</h2>
              <button onClick={() => setTab(0)}>Ver pedidos</button>
            </section>
          )}
          {active && (
            <section hidden={tab !== 1} key={active.id}>
              <small>
                #{active.order_number} ·{" "}
                {active.order_status === "EN_CAMINO"
                  ? "EN CAMINO"
                  : "ESPERANDO SALIDA"}{" "}
                · {money(active.rate)}
              </small>
              <h2>{active.address}</h2>
              <b>{active.customer_name}</b>
              <p>
                {active.payment_method} ·{" "}
                {active.cash_to_collect == null
                  ? "Verifica el cobro en caja"
                  : active.cash_to_collect
                    ? "Cobrar " + money(active.cash_to_collect)
                    : "Sin cobro en efectivo"}
              </p>
              {!active.accepted_at && (
                <button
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
                    <Phone size={19} />
                    Llamar
                  </a>
                  <a href={active.contact.message}>
                    <MessageCircle size={19} />
                    WhatsApp
                  </a>
                  <a href={active.contact.location}>
                    <MapPin size={19} />
                    Pedir ubicación
                  </a>
                </div>
              ) : (
                <small>
                  Teléfono inválido o ausente · Consulta al negocio.
                </small>
              )}
              <RideMap job={active} token={token} />
              {active.accepted_at && active.order_status === "EN_CAMINO" ? (
                <>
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
                        });
                    }}
                  >
                    Pedido entregado
                  </button>
                </>
              ) : (
                <p>
                  El negocio debe marcar la salida para habilitar la entrega.
                </p>
              )}
            </section>
          )}
          {tab === 2 && <History token={token} />}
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
        .catch(() => {});
    return () => data.subscription.unsubscribe();
  }, []);
  return (
    <div className={styles.shell} lang="es">
      <Head>
        <title>Tetsu Delivery</title>
        <meta name="robots" content="noindex,nofollow" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover"
        />
        <meta name="theme-color" content="#17251f" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="Tetsu Delivery" />
        <link rel="apple-touch-icon" href="/reparto-180.png" />
        <link rel="manifest" href="/reparto.webmanifest" />
      </Head>
      <main>
        <header>
          <Image
            unoptimized
            src="/reparto-180.png"
            width={48}
            height={48}
            alt=""
          />
          Tetsu Delivery
        </header>
        {session ? (
          <Shift session={session} key={session.user.id} />
        ) : (
          <>
            <section>
              <small>VALLEDUPAR · REPARTO</small>
              <h1>Inicia tu turno</h1>
              <form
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
                <button disabled={busy}>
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
