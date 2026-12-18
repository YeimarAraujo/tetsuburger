"use client";
import { LabPanel } from "./lab-panel";
import { useState } from "react";
import { FlaskConical, Plus, Trash2 } from "lucide-react";
import { ManualOrderForm, type ManualProduct } from "./manual-order-form";
import { KitchenTicket } from "./kitchen-ticket";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { formatCOP as money } from "@/lib/format";
import {
  advance,
  impact,
  practiceOrder,
  type Catalog,
  type PracticeOrder,
} from "@/features/orders/training";
import type { CourierOption } from "@/features/couriers/types";

const labels = {
  PENDIENTE: "Pendiente",
  CONFIRMADO: "Confirmado",
  EN_PREPARACION: "En preparación",
  LISTO: "Listo",
  EN_CAMINO: "En camino",
  ENTREGADO: "Entregado",
  CANCELADO: "Cancelado",
};
export function Training({
  catalog,
  products,
  couriers,
  defaultDeliveryFee,
}: {
  catalog: Catalog;
  products: ManualProduct[];
  couriers: CourierOption[];
  defaultDeliveryFee: number;
}) {
  const [multi, mode] = useState(false);
  const [orders, set] = useState<PracticeOrder[]>([]);
  const [creating, create] = useState(true);
  const [finished, end] = useState(false);
  if (multi)
    return (
      <>
        <div className="mx-auto flex max-w-6xl justify-end px-6 pt-4">
          <Button variant="outline" onClick={() => mode(false)}>
            Volver a prueba local
          </Button>
        </div>
        <LabPanel products={products} />
      </>
    );
  if (finished) return <p className="p-6">Sesión de prueba eliminada.</p>;
  function finish() {
    set([]);
    create(false);
    end(true);
    window.location.replace("/admin/pedidos");
  }
  return (
    <main className="mx-auto max-w-6xl space-y-4 p-3 md:p-6">
      <header className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-orange-400 bg-background/95 p-3 shadow-md backdrop-blur">
        <div>
          <h1 className="flex items-center gap-2 font-bold">
            <FlaskConical className="text-primary" />
            Modo prueba activo
          </h1>
          <p className="text-xs">
            Sin caja, consumo ni avisos. Al recargar o salir se borra todo.
          </p>
        </div>
        <Button onClick={() => mode(true)}>Prueba multidispositivo</Button>
        <Button onClick={finish}>
          <Trash2 />
          Finalizar prueba
        </Button>
      </header>
      {creating ? (
        <>
          <p className="text-sm">
            Usa datos ficticios. Los precios y las recetas corresponden al
            catálogo al abrir la sesión.
          </p>
          {orders.length > 0 && (
            <Button variant="outline" onClick={() => create(false)}>
              Volver a pruebas
            </Button>
          )}
          <ManualOrderForm
            products={products}
            couriers={couriers}
            defaultDeliveryFee={defaultDeliveryFee}
            onPractice={(draft) => {
              const created = new Date().toISOString();
              set((prev) => [
                practiceOrder(draft, prev.length + 1, catalog.recipes, created),
                ...prev,
              ]);
              create(false);
              window.scrollTo(0, 0);
            }}
          />
        </>
      ) : (
        <>
          <Button onClick={() => create(true)}>
            <Plus />
            Otro pedido de prueba
          </Button>
          <div className="grid items-start gap-4 xl:grid-cols-2">
            {orders.map((p) => (
              <PracticeCard
                key={p.order.id}
                p={p}
                catalog={catalog}
                couriers={couriers}
                change={(next) =>
                  set((prev) =>
                    prev.map((o) => (o.order.id === next.order.id ? next : o)),
                  )
                }
              />
            ))}
          </div>
        </>
      )}
    </main>
  );
}

function PracticeCard({
  p,
  catalog,
  couriers,
  change,
}: {
  p: PracticeOrder;
  catalog: Catalog;
  couriers: CourierOption[];
  change: (p: PracticeOrder) => void;
}) {
  const { order } = p;
  const { rows, sales, gross, cost, margin } = impact(p, catalog.supplies);
  const delivery = order.delivery_type === "DOMICILIO";
  const done = order.status === "CANCELADO" || order.status === "ENTREGADO";
  const editable =
    order.status === "PENDIENTE" || order.status === "CONFIRMADO";
  const next = advance(p);
  const courier =
    p.courier === "external"
      ? "Externo"
      : p.courier === "demo"
        ? "Domi de prueba"
        : couriers.find((c) => c.id === p.courier)?.name;
  const changes = rows
    .filter((r) => r.qty !== p.needs[r.id])
    .map(({ qty, supply }) =>
      qty === 0
        ? "Sin " + supply?.name
        : supply?.name + " · " + qty + " " + supply?.unit + " en total",
    );
  return (
    <section className="min-w-0 space-y-4 rounded-2xl border bg-card p-4 text-sm shadow-sm">
      <div className="flex flex-wrap justify-between gap-2">
        <strong>
          {order.id} · {order.customer_name}
        </strong>
        <Badge>{labels[order.status]}</Badge>
      </div>
      <p>
        {order.delivery_type} · {order.payment_method} · {money(order.total)}
      </p>
      {order.cash_amount !== null && (
        <p>
          Efectivo {money(order.cash_amount)} · Transferencia{" "}
          {money(order.transfer_amount ?? 0)}
        </p>
      )}
      {delivery && (
        <p>
          {order.customer_address} · Domicilio{" "}
          {order.delivery_fee_pending
            ? "por definir"
            : money(order.delivery_fee)}
        </p>
      )}
      {order.items.map((i) => (
        <p key={i.id}>
          {i.quantity} × {i.product_name}{" "}
          {i.order_item_addons
            .map((a) => " + " + a.quantity + " × " + a.addon_name)
            .join("")}
        </p>
      ))}
      {order.notes && <p className="break-words">{order.notes}</p>}
      {delivery && (
        <label className="grid gap-1">
          Asignación simulada
          <select
            className="rounded-lg border bg-background p-2"
            disabled={done || order.status === "EN_CAMINO"}
            value={p.courier}
            onChange={(e) => change({ ...p, courier: e.target.value })}
          >
            <option value="">Seleccionar domiciliario</option>
            <option value="demo">Domi de prueba</option>
            <option value="external">Servicio externo</option>
            {couriers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {order.status !== "CANCELADO" && (
        <>
          <div className="space-y-2 rounded-xl bg-muted/50 p-3">
            <strong>Impacto simulado por pedido</strong>
            <div className="grid grid-cols-2 gap-2">
              {[
                ["Venta sin envío", money(sales)],
                ["Costo de receta", money(cost)],
                ["Margen bruto", gross === null ? "—" : money(gross)],
                [
                  "Porcentaje",
                  margin === null ? "—" : margin.toFixed(1) + " %",
                ],
              ].map(([k, v]) => (
                <div key={k}>
                  <small>{k}</small>
                  <p className="font-semibold">{v}</p>
                </div>
              ))}
            </div>
            {gross === null && (
              <p role="status">
                Costo parcial. Faltan costos o recetas {p.missing.join(", ")}
              </p>
            )}
            {!!order.delivery_subsidy && (
              <p>
                Envío a cargo del negocio · {money(order.delivery_subsidy)}{" "}
                aparte del margen.
              </p>
            )}
            <p className="text-xs">
              {editable
                ? "Ajusta el consumo total antes de preparar. Usa 0 para quitar un ingrediente."
                : "Consumo previsto al preparar"}
            </p>
            {rows.map(({ id, supply: s, qty }) => (
              <label
                key={id}
                className="flex items-center justify-between gap-2 border-t py-1"
              >
                <span>
                  {s?.name ?? "Insumo sin ficha"}
                  {s && (
                    <small
                      className={
                        qty > s.current_stock ? "block text-red-600" : "block"
                      }
                    >
                      Stock {s.current_stock} →{" "}
                      {Number((s.current_stock - qty).toFixed(3))} {s.unit}
                    </small>
                  )}
                </span>
                {editable ? (
                  <Input
                    className="w-28"
                    type="number"
                    min="0"
                    step="0.001"
                    key={order.id + id}
                    defaultValue={qty}
                    onChange={(e) => {
                      const n = e.target.valueAsNumber;
                      e.target.setCustomValidity("");
                      const valid =
                        Number.isFinite(n) &&
                        n >= 0 &&
                        n <= 999999999.999 &&
                        e.target.validity.valid;
                      if (e.target.value === "" || !valid) {
                        e.target.setCustomValidity("Revisa la cantidad");
                        return;
                      }
                      change({ ...p, edits: { ...p.edits, [id]: n } });
                    }}
                    onBlur={(e) => {
                      e.target.value = String(qty);
                      e.target.setCustomValidity("");
                    }}
                  />
                ) : (
                  <span>
                    {qty} {s?.unit}
                  </span>
                )}
              </label>
            ))}
          </div>
          <KitchenTicket
            order={order}
            courier={courier}
            practiceChanges={changes}
          />
        </>
      )}
      {!done && (
        <div className="flex flex-wrap gap-2">
          <Button disabled={next === p} onClick={() => change(next)}>
            {next === p
              ? "Asigna un domi"
              : {
                  CONFIRMADO: "Confirmar",
                  EN_PREPARACION: "Preparar",
                  LISTO: "Marcar listo",
                  EN_CAMINO: "Despachar",
                  ENTREGADO: "Entregar",
                  CANCELADO: "Cancelar",
                  PENDIENTE: "Pendiente",
                }[next.order.status]}
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              change({ ...p, order: { ...order, status: "CANCELADO" } })
            }
          >
            Cancelar pedido
          </Button>
        </div>
      )}
    </section>
  );
}
