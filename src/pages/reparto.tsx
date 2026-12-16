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
        return fetch(input, { ...init, signal: controller.signal }).finally(() => clearTimeout(timeout));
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

function Shift({ session }: { session: Session }) {
  const token = session.access_token;
  const [view, setView] = useState<{
    driver: Driver;
    active: Job | null;
    jobs: Job[];
  }>();
  const [history, setHistory] = useState<Job[]>();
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
        if (action) setHistory(undefined);
      } catch (e) {
        setView(undefined);
        setHistory(undefined);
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
      <section>
        <small>MI TURNO</small>
        <h1>{view?.driver.name || "Reparto"}</h1>
        {view && (
          <>
            <p>
              {view.driver.dispatch_enabled
                ? view.driver.available
                  ? "Disponible para pedidos"
                  : "Fuera de turno"
                : "Despacho pausado"}
            </p>
            <button
              disabled={
                busy ||
                (!view.driver.dispatch_enabled && !view.driver.available)
              }
              onClick={() =>
                refresh("availability", { available: !view.driver.available })
              }
            >
              {view.driver.available
                ? "Salir del turno"
                : "Activar disponibilidad"}
            </button>
          </>
        )}
        {message && <p role="alert">{message}</p>}
        <button disabled={busy} onClick={() => refresh()}>
          {busy ? "Consultando…" : message ? "Reintentar" : "Actualizar turno"}
        </button>
      </section>
      {view && (
        <>
          <h2>{active ? "Entrega asignada" : "Pedidos disponibles"}</h2>
          {!active && !view.jobs.length && (
            <p>
              {view.driver.available
                ? "No hay ofertas por ahora."
                : "Activa tu disponibilidad para recibir pedidos."}
            </p>
          )}
          {(active ? [active] : view.jobs).map((job) => (
            <section key={job.id}>
              <small>
                PEDIDO #{job.order_number} · {money(job.rate)}
              </small>
              <h2>{job.neighborhood || "Barrio por confirmar"}</h2>
              {!active ? (
                <button
                  disabled={busy}
                  onClick={() =>
                    refresh("deliveries/" + job.id + "/accept", {
                      version: job.version,
                    })
                  }
                >
                  Aceptar pedido
                </button>
              ) : (
                <>
                  <strong>{job.customer_name}</strong>
                  <p>{job.address}</p>
                  <p>
                    {job.payment_method} ·{" "}
                    {job.cash_to_collect == null
                      ? "Consultar cobro en caja"
                      : "Cobrar " + money(job.cash_to_collect)}
                  </p>
                  {job.customer_phone && (
                    <a
                      href={"tel:" + job.customer_phone.replace(/[^+0-9]/g, "")}
                    >
                      Llamar al cliente
                    </a>
                  )}
                  {job.address && (
                    <a
                      href={
                        "https://maps.apple.com/?dirflg=d&daddr=" +
                        encodeURIComponent(
                          job.address + ", Valledupar, Colombia",
                        )
                      }
                    >
                      Ruta en Apple Maps ↗
                    </a>
                  )}
                  {job.order_status === "EN_CAMINO" ? (
                    <>
                      <Tracking job={job} token={token} />
                      {job.payment_method === "TRANSFERENCIA" ? (
                        <button
                          disabled={busy}
                          onClick={() => {
                            if (confirm("¿Ya entregaste el pedido al cliente?"))
                              void refresh(
                                "deliveries/" + job.id + "/complete",
                                { version: job.version },
                              );
                          }}
                        >
                          Confirmar entrega
                        </button>
                      ) : (
                        <p>El negocio confirma el cierre en caja.</p>
                      )}
                    </>
                  ) : (
                    <p>Esperando salida del pedido.</p>
                  )}
                </>
              )}
            </section>
          ))}
          <button
            disabled={busy}
            onClick={async () => {
              if (history) return setHistory(undefined);
              try {
                setHistory(await api<Job[]>(token, "deliveries/history"));
              } catch {
                setMessage("No se pudo consultar el historial.");
              }
            }}
          >
            {history ? "Ocultar historial" : "Historial de entregas"}
          </button>
          {history && (
            <section>
              {history.length
                ? history.map((j) => (
                    <p key={j.id}>
                      #{j.order_number} · {j.neighborhood} · {money(j.rate)}
                    </p>
                  ))
                : "Aún no hay entregas."}
            </section>
          )}
        </>
      )}
      <button onClick={() => auth.signOut({ scope: "local" })}>
        Cerrar sesión
      </button>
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
