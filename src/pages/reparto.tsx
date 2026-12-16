import { StreetMap } from "@/components/street-map";
import type { DeliveryPoint } from "@/components/delivery-point-map";
import { Bike, Route, History as Clock, UserRound } from "lucide-react";
import Head from "next/head";
import Image from "next/image";
import { useEffect, useState, useRef, useCallback } from "react";
import { createClient, type Session } from "@supabase/supabase-js";
import styles from "@/features/delivery/reparto.module.css";

const auth = createClient(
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
).auth;

type Driver = { name: string; available: boolean; dispatch_enabled: boolean };
type Job = {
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
            if (coords.accuracy > 200) {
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
                capturedAt: new Date(timestamp).toISOString(),
                version: job.version,
              },
            );
            if (live)
              setNote(
                result.recorded
                  ? "Ubicación enviada · " + new Date().toLocaleTimeString()
                  : "Ubicación sin confirmar",
              );
          } catch (e) {
            fail(
              e instanceof Error
                ? e.message
                : "No se pudo enviar la ubicación.",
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
    const timer = setInterval(locate, 15000);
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
          if (navigator.geolocation) setEnabled(!enabled);
          else setNote("GPS no disponible");
        }}
      >
        {enabled ? "Detener ubicación" : "Compartir ubicación con el negocio"}
      </button>
      <small>
        Solo durante esta entrega con la app visible. Al abrir Mapas se pausa.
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
                · {j.payment_method}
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
  const [view, setView] = useState<{
    driver: Driver;
    active: Job | null;
    jobs: Job[];
  }>();
  const [tab, setTab] = useState(0);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const refresh = useCallback(
    async (action?: string, body?: object) => {
      if (running.current) return;
      running.current = true;
      setBusy(true);
      try {
        if (action) await api(token, action, body);
        const driver = await api<Driver>(token, "me");
        const active = await api<Job | null>(token, "active-delivery");
        const jobs =
          active || !driver.available || !driver.dispatch_enabled
            ? []
            : await api<Job[]>(token, "offers");
        setView({ driver, active, jobs });
        setMessage("");
        if (action?.endsWith("/accept")) setTab(1);
        if (action?.endsWith("/complete")) setTab(2);
      } catch (e) {
        setView(undefined);

        setMessage(
          (action ? "Actualiza el turno para comprobar el cambio. " : "") +
            (e instanceof Error && e.name === "Error"
              ? e.message
              : "Sin respuesta del servidor. Revisa tu conexión."),
        );
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
    [token],
  );
  useEffect(() => {
    const update = () => {
      if (!document.hidden) void refresh();
    };
    const timer = setInterval(update, 20000);
    const start = setTimeout(update, 0);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      clearTimeout(start);
      document.removeEventListener("visibilitychange", update);
    };
  }, [refresh]);
  const active = view?.active;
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
                <button onClick={() => auth.signOut({ scope: "local" })}>
                  Cerrar sesión
                </button>
              )}
            </section>
          )}
          {tab === 0 && (
            <>
              {active ? (
                <section>
                  <small>EN TU TURNO</small>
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
              {active.customer_phone && (
                <a
                  href={"tel:" + active.customer_phone.replace(/[^+0-9]/g, "")}
                >
                  Llamar al cliente
                </a>
              )}
              <RideMap job={active} token={token} />
              {active.order_status === "EN_CAMINO" ? (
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
                  <Tracking job={active} token={token} />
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
