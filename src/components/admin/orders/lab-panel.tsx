"use client";
import { useState, useEffect, useMemo } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LabMap } from "@/components/lab-map";
import { StreetMap } from "@/components/street-map";
import { createClient } from "@/lib/supabase/client";
import { useLab } from "@/features/delivery/use-lab";
import type { LabJob, Point } from "@/features/delivery/lab";
import { KitchenTicket } from "./kitchen-ticket";
import { practiceOrder } from "@/features/orders/training";
import { formatCOP } from "@/lib/format";
import { toast } from "sonner";
import { iosLabel } from "@/features/delivery/ios-alerts";

function labTicket(j: LabJob) {
  return {
    ...practiceOrder(
      {
        lines: [
          {
            product: { id: j.id, price: j.price, name: j.name },
            quantity: j.qty,
            addons: [],
          },
        ],
        customerName: "Cliente de prueba",
        customerPhone: "",
        address: j.address,
        barrio: "Ensayo",
        courier: "",
        deliveryType: "DOMICILIO",
        paymentMethod: "EFECTIVO",
        cash: null,
        notes: "No despachar",
        fee: 0,
        subtotal: j.price * j.qty,
        total: j.price * j.qty,
        pending: false,
        subsidy: 0,
      },
      j.number,
      [],
      j.created,
    ).order,
    status: j.stage === "Entregado" ? "ENTREGADO" as const
      : j.stage === "Cancelado" ? "CANCELADO" as const : "CONFIRMADO" as const,
  };
}
export function LabPanel({
  products,
  guest = false,
}: {
  products: { id: string; name: string; price: number }[];
  guest?: boolean;
}) {
  const db = useMemo(() => (guest ? undefined : createClient()), [guest]);
  const {
    view: v,
    run,
    act,
    latency,
    error,
    busy,
    route,
  } = useLab(guest ? "guest" : "admin", db);
  const [product, choose] = useState(products[0]?.id ?? ""),
    [qty, count] = useState(1),
    [address, write] = useState("Destino de prueba"),
    [point, pin] = useState<Point>(),
    [now, tick] = useState(0);
  const [origin, host] = useState("");
  useEffect(() => {
    const t = setTimeout(() => {
      host(location.origin);
      tick(Date.now());
      if (guest) void run("join", { invitation: location.hash.split(".")[1] });
      else void run("resume");
    }, 0);
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => {
      clearTimeout(t);
      clearInterval(timer);
    };
  }, [guest, run]);
  const url = origin + "/ensayo#" + v?.code + "." + v?.invitation;
  const drivers = Object.entries(v?.drivers ?? {});
  const left = v
    ? Math.max(0, Math.ceil((Date.parse(v.expires) - now) / 1000))
    : 0;
  const duration =
    Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0");
  return (
    <main className="mx-auto max-w-6xl space-y-4 p-3 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-zinc-900 p-5 text-white">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-orange-300">
            Modo prueba · {guest ? "Cliente" : "Multidispositivo"}
          </p>
          <h1 className="text-xl font-semibold">
            {v ? "Sesión " + v.code + " · " + duration : "Ensayo de domicilios"}
          </h1>
          <p className="text-sm">
            Sin ventas, pagos ni consumo de insumos. Usa datos ficticios.
          </p>
        </div>
        {!guest && (
          <Button
            disabled={busy}
            onClick={async () => {
              if (v) {
                if (
                  !confirm("¿Eliminar esta sesión para todos los dispositivos?")
                )
                  return;
                await run("end");
              } else await run("create");
            }}
          >
            {v ? "Finalizar y borrar" : "Crear sesión de 1 hora"}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">
          {error}
        </p>
      )}
      {!v && guest && !error && <p>Comprobando invitación…</p>}
      {v && (
        <>
          {!guest && (
            <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
              <section className="grid justify-items-center gap-3 rounded-2xl border bg-card p-4">
                <QRCodeSVG
                  value={url}
                  size={148}
                  marginSize={3}
                  title="Invitación de ensayo"
                />
                <strong>Perfil → Modo prueba → {v.code}</strong>
                <small>
                  Comparte solo con participantes. El cliente abre el enlace y
                  el domi lee el QR desde la app.
                </small>
                <Button
                  onClick={async () => {
                    try {
                      if (navigator.share) await navigator.share({ url });
                      else {
                        await navigator.clipboard.writeText(url);
                        toast.success("Invitación copiada");
                      }
                    } catch {
                      window.prompt("Enlace privado", url);
                    }
                  }}
                >
                  Compartir invitación
                </Button>
              </section>
              <section className="space-y-3 rounded-2xl border bg-card p-4">
                <h2 className="font-semibold">Diagnóstico de conexión</h2>
                <p className="text-sm">
                  API {latency ? latency + " ms" : "conectada"} ·{" "}
                  {v.guest ? "Cliente ingresó" : "Esperando cliente"} ·{" "}
                  {drivers.length} domis inscritos
                </p>
                {drivers.length>0 && (v.positions.length ? <LabMap fleet={v.positions.filter(f=>v.drivers[f.driver]).map(f=>({...f,name:v.drivers[f.driver].name}))}/> : <p className="text-sm">Esperando señal GPS de los domiciliarios…</p>)}
                {!drivers.length && (
                  <p className="text-sm text-muted-foreground">
                    Entra desde Perfil en la APK o la PWA para probar avisos,
                    sonido y GPS.
                  </p>
                )}
                {drivers.map(([id, d]) => {
                  const f = v.positions.find((f) => f.driver === id);
                  const age = f
                    ? Math.max(
                        0,
                        Math.floor((now - Date.parse(f.captured_at)) / 1000),
                      )
                    : 0;
                  return (
                    <div key={id} className="space-y-2 border-t pt-3 text-sm">
                      <strong>{d.name}</strong>
                      {iosLabel(d.pushStatus) && <p className="text-xs font-medium text-orange-700">{iosLabel(d.pushStatus)}</p>}
                      <p>
                        {!d.alerts
                          ? "Sin push remoto"
                          : d.notice && d.ack === d.notice
                            ? "Push confirmado por dispositivo"
                            : d.notice
                              ? "Esperando confirmación push"
                              : "Dispositivo registrado"}{" "}
                        · Sonido {d.sound ?? "por comprobar"}
                      </p>
                      <p>
                        {f
                          ? (age > 90 ? "GPS desactualizado" : "GPS activo") +
                            " · ±" +
                            Math.round(f.point.accuracy) +
                            " m · hace " +
                            age +
                            " s"
                          : (d.gps ?? "GPS pendiente")}
                      </p>
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() => run("ping", { target: id })}
                      >
                        Enviar push de prueba
                      </Button>
                    </div>
                  );
                })}
                <div
                  className="max-h-44 overflow-auto rounded-xl bg-muted p-3 text-xs"
                  aria-label="Historial de eventos"
                >
                  {v.events.map((e, n) => (
                    <p key={e.at + n} className="py-1 tabular-nums">
                      {new Date(e.at).toLocaleTimeString("es-CO", {
                        timeZone: "America/Bogota",
                      })}{" "}
                      · {e.text}
                    </p>
                  ))}
                </div>
              </section>
            </div>
          )}
          <div className="grid items-start gap-4 md:grid-cols-2">
            <section className="grid gap-3 rounded-2xl border bg-card p-4">
              <h2 className="font-semibold">Crear pedido de prueba</h2>
              <select
                className="w-full rounded-lg border bg-background p-2"
                aria-label="Producto"
                value={product}
                onChange={(e) => choose(e.target.value)}
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {formatCOP(p.price)}
                  </option>
                ))}
              </select>
              <label>
                Cantidad
                <Input
                  type="number"
                  min={1}
                  max={20}
                  value={qty}
                  onChange={(e) => count(Number(e.target.value))}
                />
              </label>
              <Input
                aria-label="Referencia ficticia"
                maxLength={120}
                value={address}
                onChange={(e) => write(e.target.value)}
              />
              <small>Toca el mapa para fijar el destino de ensayo.</small>
              <StreetMap point={point} onChange={pin} />
              <Button
                disabled={
                  busy ||
                  !product ||
                  !point ||
                  !Number.isInteger(qty) ||
                  qty < 1 ||
                  qty > 20
                }
                onClick={() => run("order", { point, product, qty, address })}
              >
                Enviar pedido de prueba
              </Button>
            </section>
            <div className="space-y-3">
              {!v.jobs.length && <p>Sin pedidos de ensayo todavía.</p>}
              {v.jobs.map((j) => {
                const done = ["Cancelado", "Entregado"].includes(j.stage);
                const fix = v.positions.find((f) => f.driver === j.driver);
                const r =
                  route?.job === j.id && route.driver === j.driver
                    ? route
                    : null;
                return (
                  <section
                    key={j.id}
                    className="space-y-3 rounded-2xl border bg-card p-4 text-sm"
                  >
                    <h3 className="font-bold">
                      PRUEBA-{j.number} · {j.stage}
                    </h3>
                    <p>
                      {j.qty} × {j.name} · {formatCOP(j.price * j.qty)} ·{" "}
                      {j.address}
                    </p>
                    {!guest && !done && (
                      <>
                        {j.driver && (
                          <p>
                            {v.drivers[j.driver]?.name} ·{" "}
                            {j.received ? "Recibido" : "Esperando recepción"}
                          </p>
                        )}
                        {["Pendiente", "Confirmado", "Preparando"].includes(
                          j.stage,
                        ) ? (
                          <Button
                            disabled={busy}
                            onClick={() => act("next", j)}
                          >
                            {j.stage === "Pendiente"
                              ? "Confirmar"
                              : j.stage === "Confirmado"
                                ? "Preparar"
                                : "Marcar listo"}
                          </Button>
                        ) : (
                          <>
                            <p>
                              {j.stage === "Listo"
                                ? "Los domis pueden tomar este pedido. También puedes asignarlo."
                                : "Reasignar pedido"}
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {drivers
                                .filter(([id]) => j.driver !== id)
                                .map(([id, d]) => (
                                  <Button
                                    key={id}
                                    size="sm"
                                    disabled={busy}
                                    onClick={() =>
                                      act("assign", j, { target: id })
                                    }
                                  >
                                    Asignar a {d.name}
                                  </Button>
                                ))}
                              {j.stage==="En camino" && <Button size="sm" disabled={busy} onClick={()=>act("deliver",j)}>Marcar entregado</Button>}
                              {["Asignado", "Aceptado"].includes(j.stage) && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => act("offer", j)}
                                >
                                  Liberar
                                </Button>
                              )}
                            </div>
                            {j.driver && (
                              <>
                                <LabMap
                                  key={j.driver}
                                  point={j.destination}
                                  center={fix?.point}
                                  path={r?.path}
                                />
                                <Button
                                  disabled={busy || !fix}
                                  onClick={() => act("route", j)}
                                >
                                  Probar recorrido
                                </Button>
                                {r && (
                                  <p>
                                    {(r.distanceMeters / 1000).toFixed(1)} km ·{" "}
                                    {Math.ceil(r.durationSeconds / 60)} min ·{" "}
                                    {r.provider}
                                  </p>
                                )}
                              </>
                            )}
                          </>
                        )}
                        {j.stage !== "Pendiente" && (
                          <KitchenTicket
                            order={labTicket(j)}
                            courier={
                              j.driver ? v.drivers[j.driver]?.name : undefined
                            }
                            practiceChanges={[]}
                            practiceJobId={!guest ? j.id : undefined}
                          />
                        )}
                      </>
                    )}
                    {!done && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => act("cancel", j)}
                      >
                        Cancelar pedido
                      </Button>
                    )}
                  </section>
                );
              })}
            </div>
          </div>
        </>
      )}
    </main>
  );
}
