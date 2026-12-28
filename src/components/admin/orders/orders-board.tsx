"use client";

import { OrderDedication, useDedications } from "./order-dedication";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  Bell,
  BellOff,
  Banknote,
  Clock,
  Landmark,
  Loader2,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Store,
  Trash2,
  TriangleAlert,
  Truck,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { playNewOrderSound } from "@/lib/sound";
import {
  addOrderItem,
  removeOrderItem,
  setBoardMuted,
  setDeliveryRetained,
  undoOrderStatus,
  updateOrderStatus,
  updatePaymentMethod,
  updateOrderTotals,
} from "@/features/orders/board-actions";
import {
  getOrderConsumptionBreakdown,
  saveOrderConsumptionOverrides,
  type ConsumptionBreakDownItem,
} from "@/features/orders/consumption-actions";
import {
  ACTIVE_STATUSES,
  ORDER_STATUS_META,
  nextStatusFor,
} from "@/lib/order-status";
import { formatCOP, formatOrderNumber } from "@/lib/format";
import { addonCharged, addonLabel } from "@/lib/addons";
import { lineUnitValue, maxRemovableUnits } from "@/lib/order-edit";
import { paymentLabel } from "@/lib/payments";
import { cn } from "@/lib/utils";
import type { OrderItemAddon, OrderStatus, PaymentMethod } from "@/types/db";
import type { ManualProduct } from "@/components/admin/orders/manual-order-form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { phaseLabel, type Phase } from "@/features/delivery/logistics";
import { KitchenTicket } from "./kitchen-ticket";
import { CourierAssignment } from "@/components/admin/orders/courier-assignment";
import { PushProvider,AssignmentPush } from "@/components/admin/push-status";
import type { CourierOption } from "@/features/couriers/types";

export interface BoardOrder {
  id: string;
  order_number: number;
  origin: string;
  status: OrderStatus;
  customer_name: string;
  customer_phone: string;
  customer_address: string;
  delivery_type: string;
  payment_method: string;
  /** Solo en pago MIXTO (suman el total); null en los demás medios. */
  cash_amount: number | null;
  transfer_amount: number | null;
  delivery_fee: number;
  delivery_fee_pending?: boolean;
  delivery_subsidy?: number | null;
  delivery_fee_retained: boolean;
  courier_id?: string | null;
  delivery_assignments?: (Phase & { status: string })[];
  courier_external?: boolean;
  delivery_external_provider?: string | null;
  delivery_external_cost?: number | null;
  delivery_offer_open?: boolean;
  driver_handoff_at?: string | null;
  courier_rate?: number | null;
  /** Domicilio gratis por promoción. */
  free_delivery?: boolean;
  subtotal: number;
  final_adjustment: number;
  total: number;
  notes: string;
  created_at: string;
  items: BoardItem[];
}

export interface BoardItem {
  id: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  /** Regalo de promoción (a $0): hay que entregarlo con el pedido. */
  is_gift?: boolean;
  order_item_addons: OrderItemAddon[];
}

/** Cuántas unidades se pueden quitar: no se puede dejar el pedido sin nada que cobrar. */
function maxRemovable(order: BoardOrder, item: BoardItem): number {
  return maxRemovableUnits(order.items, item.id);
}

const BOARD_COLUMNS: OrderStatus[] = [
  "PENDIENTE",
  "CONFIRMADO",
  "EN_PREPARACION",
  "LISTO",
  "EN_CAMINO",
];

/** Texto del botón principal según el estado al que pasa el pedido. */
const ADVANCE_LABEL: Partial<Record<OrderStatus, string>> = {
  CONFIRMADO: "Confirmar",
  EN_PREPARACION: "A cocina",
  LISTO: "Marcar listo",
  EN_CAMINO: "Despachar",
  ENTREGADO: "Entregar",
};

const DELIVERY_LABEL: Record<string, string> = {
  DOMICILIO: "Domicilio",
  RECOGIDA: "Recoge",
  LOCAL: "En el local",
};

const MINS_WARNING = 15;

type LiveStatus = "connecting" | "live" | "offline";

function elapsedMinutes(createdAt: string, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - new Date(createdAt).getTime()) / 60000));
}

function courierCashCollected(order: BoardOrder) {
  if (order.payment_method === "TRANSFERENCIA") return 0;
  if (order.payment_method === "MIXTO") return Number(order.cash_amount ?? 0);
  return Number(order.total);
}

async function fetchOrderDetail(
  supabase: ReturnType<typeof createClient>,
  orderId: string
): Promise<BoardOrder | null> {
  const { data } = await supabase
    .from("orders")
    .select("*,delivery_assignments(status,received_at,accepted_at,departed_at,handed_at), items:order_items(*, order_item_addons(*))")
    .eq("id", orderId)
    .single();

  return (data as unknown as BoardOrder) ?? null;
}

export function OrdersBoard({
  initialOrders,
  deliveryFeeBusiness = 0,
  products = [],
  initialMuted = false,
  couriers,
  couriersAvailable,
  dispatchEnabled,
}: {
  initialOrders: BoardOrder[];
  deliveryFeeBusiness?: number;
  products?: ManualProduct[];
  initialMuted?: boolean;
  couriers: CourierOption[];
  couriersAvailable: boolean;
  dispatchEnabled?: boolean;
}) {
  const [orders, setOrders] = useState<BoardOrder[]>(initialOrders);
  const dedications = useDedications(orders);
  const [muted, setMuted] = useState(initialMuted);
  const [now, setNow] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);
  const [liveStatus, setLiveStatus] = useState<LiveStatus>("connecting");
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());
  const [mobileStatus, setMobileStatus] = useState<OrderStatus>(
    () => BOARD_COLUMNS.find((s) => initialOrders.some((o) => o.status === s)) ?? "PENDIENTE"
  );
  const [cancelTarget, setCancelTarget] = useState<BoardOrder | null>(null);
  const [deliveryTarget, setDeliveryTarget] = useState<BoardOrder | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [chargeTarget, setChargeTarget] = useState<BoardOrder | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<BoardOrder | null>(null);
  const [consumptionTarget, setConsumptionTarget] = useState<BoardOrder | null>(null);
  const [addItemTarget, setAddItemTarget] = useState<BoardOrder | null>(null);
  const [addItemSearch, setAddItemSearch] = useState("");
  const [addItemProduct, setAddItemProduct] = useState<ManualProduct | null>(null);
  const [addItemQty, setAddItemQty] = useState(1);
  const [addItemAddons, setAddItemAddons] = useState<Record<string, number>>({});
  const [addingItem, setAddingItem] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<{
    order: BoardOrder;
    item: BoardItem;
  } | null>(null);
  const [removeQty, setRemoveQty] = useState(1);
  const [removingItem, setRemovingItem] = useState(false);
  const mutedRef = useRef(initialMuted);
  const pendingRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  function toggleMuted() {
    const next = !muted;
    setMuted(next);
    mutedRef.current = next;
    void setBoardMuted(next);
  }

  const upsertOrder = useCallback((order: BoardOrder) => {
    setOrders((prev) => {
      const isActive = ACTIVE_STATUSES.includes(order.status);
      const rest = prev.filter((o) => o.id !== order.id);
      return isActive ? [...rest, order].sort((a, b) =>
        a.created_at.localeCompare(b.created_at)
      ) : rest;
    });
  }, []);

  const refreshAll = useCallback(async () => {
    setRefreshing(true);
    const supabase = createClient();
    const { data, error } = await supabase
      .from("orders")
      .select("*,delivery_assignments(status,received_at,accepted_at,departed_at,handed_at), items:order_items(*, order_item_addons(*))")
      .in("status", ACTIVE_STATUSES)
      .order("created_at");

    if (error) {
      toast.error("No se pudieron cargar los pedidos. Revisa tu conexión.");
    } else {
      setOrders(((data ?? []) as unknown as BoardOrder[]).sort((a, b) =>
        a.created_at.localeCompare(b.created_at)
      ));
    }
    setRefreshing(false);
  }, []);

  // ---- Suscripción Realtime
  useEffect(() => {
    const supabase = createClient();
    let wasOffline = false;

    const channel = supabase
      .channel("orders-board")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "delivery_assignments" }, async event => {
        if (!["ASSIGNED", "COMPLETED"].includes(event.new.status)) return;
        const detail = await fetchOrderDetail(supabase, event.new.order_id);
        if (detail) upsertOrder(detail);
      })
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "orders" },
        async (payload) => {
          if (payload.eventType === "INSERT") {
            const detail = await fetchOrderDetail(supabase, payload.new.id);
            if (!detail) return;
            upsertOrder(detail);

            if (detail.status === "PENDIENTE" && !mutedRef.current) {
              playNewOrderSound();
              toast.success(
                `Nuevo pedido ${formatOrderNumber(detail.order_number)} · ${formatCOP(Number(detail.total))}`
              );
            }
          }

          if (payload.eventType === "UPDATE") {
            const detail = await fetchOrderDetail(supabase, payload.new.id);
            if (!detail) return;
            upsertOrder(detail);

            if (
              mutedRef.current === false &&
              detail.status !== (payload.old as { status?: OrderStatus }).status
            ) {
              toast.info(
                `Pedido ${formatOrderNumber(detail.order_number)} → ${detail.driver_handoff_at && detail.status === "EN_CAMINO" ? "Entregado · Recaudo pendiente" : ORDER_STATUS_META[detail.status].label}`
              );
            }
          }
        }
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setLiveStatus("live");
          // Tras una caída se recargan los pedidos que llegaron sin conexión.
          if (wasOffline) void refreshAll();
          wasOffline = false;
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setLiveStatus("offline");
          wasOffline = true;
        }
      });

    // Al volver a la pestaña (móvil bloqueado, otra app) se sincroniza.
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshAll();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      void supabase.removeChannel(channel);
    };
  }, [upsertOrder, refreshAll]);

  /** Ejecuta una acción sobre un pedido bloqueando sus botones mientras dura. */
  async function withPending(orderId: string, action: () => Promise<void>) {
    // El ref corta el segundo clic aunque llegue antes del re-render.
    if (pendingRef.current.has(orderId)) return;
    pendingRef.current.add(orderId);
    setPendingIds((prev) => new Set(prev).add(orderId));
    try {
      await action();
    } finally {
      pendingRef.current.delete(orderId);
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(orderId);
        return next;
      });
    }
  }

  function handleAdvance(order: BoardOrder, next: OrderStatus, deliveryConfirmed = false) {
    if (next === "ENTREGADO" && order.courier_id && !deliveryConfirmed) {
      setDeliveryTarget(order);
      return;
    }
    return withPending(order.id, async () => {
      const delivery = deliveryConfirmed && order.courier_id ? {
        courierId: order.courier_id, expectedFee: Number(order.courier_rate),
      } : undefined;
      const result = await updateOrderStatus(order.id, next, undefined, delivery);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(
        `Pedido ${formatOrderNumber(order.order_number)} → ${ORDER_STATUS_META[next].label}`,
        undoToastOptions(order)
      );
      if (deliveryConfirmed) setDeliveryTarget(null);
      // Re-consulta el pedido tras el cambio para no pisar valores (ej. delivery_fee_retained)
      // desde un cierre desactualizado de la tarjeta.
      const supabase = createClient();
      const detail = await fetchOrderDetail(supabase, order.id);
      if (detail) upsertOrder(detail);
      else upsertOrder({ ...order, status: next });
    });
  }

  /** Aviso con botón "Deshacer" (el servidor lo acepta durante 2 minutos). */
  function undoToastOptions(order: BoardOrder) {
    return {
      duration: 20_000,
      action: {
        label: "Deshacer",
        onClick: () => void handleUndo(order),
      },
    };
  }

  function handleUndo(order: BoardOrder) {
    return withPending(order.id, async () => {
      const result = await undoOrderStatus(order.id);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      const supabase = createClient();
      const detail = await fetchOrderDetail(supabase, order.id);
      if (detail) upsertOrder(detail);
      toast.info(
        `Pedido ${formatOrderNumber(order.order_number)} volvió a ${result.status ? ORDER_STATUS_META[result.status].label : "su estado anterior"
        }`
      );
    });
  }

  function handleCancel() {
    const target = cancelTarget;
    if (!target) return;
    return withPending(target.id, async () => {
      const result = await updateOrderStatus(target.id, "CANCELADO", cancelReason);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(
        `Pedido ${formatOrderNumber(target.order_number)} cancelado`,
        undoToastOptions(target)
      );
      upsertOrder({ ...target, status: "CANCELADO" });
      setCancelTarget(null);
      setCancelReason("");
    });
  }

  function toggleDeliveryRetained(order: BoardOrder) {
    return withPending(order.id, async () => {
      const newValue = !order.delivery_fee_retained;
      const result = await setDeliveryRetained(order.id, newValue);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      upsertOrder({ ...order, delivery_fee_retained: newValue });
      toast.success(
        newValue
          ? "Domicilio ahora retenido por la empresa"
          : "Domicilio marcado como repartidor externo"
      );
    });
  }

  function addItemCost(): number {
    if (!addItemProduct) return 0;
    const addonSum = addItemProduct.addons.reduce(
      (s, a) => s + addonCharged({ ...a, quantity: addItemAddons[a.id] ?? 0 }),
      0
    );
    return (Number(addItemProduct.price) + addonSum) * addItemQty;
  }

  function openAddItem(order: BoardOrder) {
    setAddItemTarget(order);
    setAddItemSearch("");
    setAddItemProduct(null);
    setAddItemQty(1);
    setAddItemAddons({});
  }

  async function confirmAddItem() {
    if (!addItemTarget || !addItemProduct || addingItem) return;
    setAddingItem(true);

    const result = await addOrderItem(
      addItemTarget.id,
      [
        {
          product_id: addItemProduct.id,
          quantity: addItemQty,
          addons: addItemProduct.addons
            .filter((a) => (addItemAddons[a.id] ?? 0) > 0)
            .map((a) => ({
              addon_id: a.id,
              quantity: addItemAddons[a.id] ?? 1,
            })),
        },
      ]
    );

    setAddingItem(false);

    if (result.error) {
      toast.error(result.error);
      return;
    }

    toast.success("Producto agregado al pedido");
    if (result.payment && result.payment.payment_method !== addItemTarget.payment_method) {
      toast.info(
        `El medio de pago pasó a ${paymentLabel(result.payment.payment_method)}: la transferencia ya cubre el total.`
      );
    }
    setAddItemTarget(null);
    setAddItemProduct(null);
    setAddItemAddons({});
    await refreshAll();
  }

  function openRemoveItem(order: BoardOrder, item: BoardItem) {
    setRemoveTarget({ order, item });
    setRemoveQty(1);
  }

  async function confirmRemoveItem() {
    if (!removeTarget || removingItem) return;
    const { order, item } = removeTarget;
    setRemovingItem(true);

    const result = await removeOrderItem(order.id, item.id, removeQty);

    setRemovingItem(false);

    if (result.error) {
      toast.error(result.error);
      return;
    }

    toast.success(
      removeQty >= item.quantity
        ? `${item.product_name} se quitó del pedido`
        : `Se quitó ${removeQty} de ${item.product_name}`
    );
    if (result.payment && result.payment.payment_method !== order.payment_method) {
      toast.info(`El medio de pago pasó a ${paymentLabel(result.payment.payment_method)} al cambiar el total.`);
    }
    setRemoveTarget(null);
    await refreshAll();
  }

  const filteredAddItems = useMemo(() => {
    const q = addItemSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) => p.name.toLowerCase().includes(q));
  }, [products, addItemSearch]);

  const handed = orders.filter(o => o.status === "EN_CAMINO" && o.driver_handoff_at && o.courier_id);
  const counts = useMemo(() => {
    const map = Object.fromEntries(BOARD_COLUMNS.map((s) => [s, 0])) as Record<OrderStatus, number>;
    for (const o of orders) if (!(o.status === "EN_CAMINO" && o.driver_handoff_at && o.courier_id)) map[o.status] = (map[o.status] ?? 0) + 1;
    return map;
  }, [orders]);

  const liveMeta = {
    connecting: { label: "Conectando…", dot: "bg-amber-500 animate-pulse", text: "text-muted-foreground" },
    live: { label: "En vivo", dot: "bg-emerald-500 animate-pulse", text: "text-muted-foreground" },
    offline: { label: "Sin conexión en vivo: refresca para ver pedidos nuevos", dot: "bg-red-500", text: "text-red-600 dark:text-red-400" },
  }[liveStatus];

  return (
    <div className="space-y-4">
      {/* Barra de control */}
      <div className="flex flex-wrap items-center gap-2">
        <span
          role="status"
          className={cn("flex items-center gap-1.5 text-xs font-medium", liveMeta.text)}
        >
          <span className={cn("size-2 rounded-full", liveMeta.dot)} />
          {liveMeta.label}
        </span>

        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="outline"
            onClick={toggleMuted}
            aria-pressed={!muted}
            title={muted ? "Activar sonido de pedidos nuevos" : "Silenciar pedidos nuevos"}
          >
            {muted ? <BellOff className="size-4" /> : <Bell className="size-4 text-primary" />}
            <span className="hidden sm:inline">{muted ? "Sonido apagado" : "Sonido activo"}</span>
          </Button>
          <Button variant="outline" onClick={() => void refreshAll()} disabled={refreshing}>
            <RefreshCw className={cn("size-4", refreshing && "animate-spin")} />
            <span className="hidden sm:inline">Refrescar</span>
          </Button>
        </div>
      </div>

      {/* Selector de estado (móvil y tableta): una columna a la vez */}
      <div
        role="tablist"
        aria-label="Estado de los pedidos"
        className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 lg:hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {BOARD_COLUMNS.map((status) => {
          const active = status === mobileStatus;
          return (
            <button
              key={status}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setMobileStatus(status)}
              className={cn(
                "flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition-colors",
                active ? ORDER_STATUS_META[status].badgeClass : "bg-background text-muted-foreground"
              )}
            >
              {ORDER_STATUS_META[status].label}
              <span
                className={cn(
                  "min-w-5 rounded-full px-1.5 text-xs tabular-nums",
                  active ? "bg-white/60" : "bg-muted"
                )}
              >
                {counts[status]}
              </span>
            </button>
          );
        })}
      </div>

      {handed.length > 0 && <section aria-label="Entregados pendientes de recaudo" className="space-y-2 rounded-2xl border bg-card p-4">
        <h2 className="text-sm font-semibold">Entregados · Recaudo pendiente ({handed.length})</h2>
        {handed.map(o => <div key={o.id} className="flex flex-wrap items-center gap-3 border-t pt-2 text-sm">
          <Badge className="bg-emerald-700 text-white">Entregado</Badge>
          <strong>{formatOrderNumber(o.order_number)} · {o.customer_name}</strong>
          <span>{couriers?.find(c => c.id === o.courier_id)?.name} · {new Date(o.driver_handoff_at!).toLocaleTimeString("es-CO", { timeZone: "America/Bogota", hour: "2-digit", minute: "2-digit" })}</span>
          <span className="font-semibold tabular-nums">{formatCOP(courierCashCollected(o))}</span>
          <Button className="ml-auto" size="sm" disabled={pendingIds.has(o.id)} onClick={() => handleAdvance(o, "ENTREGADO")}>Confirmar recaudo</Button>
        </div>)}
      </section>}
      <PushProvider>
      {/* Columnas */}
      <div className="grid gap-3 lg:grid-cols-5">
        {BOARD_COLUMNS.map((status) => {
          const colOrders = orders.filter((o) => o.status === status && !handed.includes(o));
          const meta = ORDER_STATUS_META[status];

          return (
            <section
              key={status}
              aria-label={meta.label}
              className={cn("min-w-0 space-y-2", status !== mobileStatus && "hidden lg:block")}
            >
              <h2
                className={cn(
                  "sticky top-14 z-10 hidden rounded-lg border px-3 py-1.5 text-xs font-bold uppercase tracking-wide lg:block",
                  meta.badgeClass
                )}
              >
                {meta.label} ({colOrders.length})
              </h2>

              {colOrders.length === 0 ? (
                <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
                  Sin pedidos {meta.label.toLowerCase()}
                </p>
              ) : (
                colOrders.map((order) => (
                  <OrderCard
                    dedications={dedications}
                    key={order.id}
                    order={order}
                    now={now}
                    pending={pendingIds.has(order.id)}
                    deliveryFeeBusiness={deliveryFeeBusiness}
                    couriers={couriersAvailable ? couriers : undefined}
                    dispatchEnabled={dispatchEnabled}
                    onCourierSaved={async () => {
                      const detail = await fetchOrderDetail(createClient(), order.id);
                      if (detail) upsertOrder(detail);
                    }}
                    onAdvance={handleAdvance}
                    onToggleRetained={toggleDeliveryRetained}
                    onEditCharge={setChargeTarget}
                    onEditPayment={setPaymentTarget}
                    onAddItem={openAddItem}
                    onRemoveItem={openRemoveItem}
                    onConsumption={setConsumptionTarget}
                    onCancel={(o) => {
                      setCancelReason("");
                      setCancelTarget(o);
                    }}
                  />
                ))
              )}
            </section>
          );
        })}
      </div>

      </PushProvider>
      <Dialog open={!!deliveryTarget} onOpenChange={(open) => { if (!open) setDeliveryTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{deliveryTarget?.driver_handoff_at ? "Confirmar recaudo" : "Confirmar entrega"}</DialogTitle>
            <DialogDescription>
              {deliveryTarget && courierCashCollected(deliveryTarget) > 0
                ? "Confirma solo cuando la caja haya recibido todo el efectivo del pedido."
                : "Confirma la entrega para sumar la tarifa a la liquidación del domiciliario."}
            </DialogDescription>
          </DialogHeader>
          {deliveryTarget && (
            <form className="space-y-4" onSubmit={(event) => {
              event.preventDefault();
              void handleAdvance(deliveryTarget, "ENTREGADO", true);
            }}>
              <div className="grid grid-cols-2 gap-3 rounded-lg bg-muted p-3 text-sm">
                <div><p className="text-muted-foreground">A pagar por el domicilio</p>
                  <p className="text-lg font-semibold tabular-nums">{formatCOP(Number(deliveryTarget.courier_rate))}</p></div>
                {courierCashCollected(deliveryTarget) > 0 && (
                  <div><p className="text-muted-foreground">Efectivo recibido en caja</p>
                    <p className="text-lg font-semibold tabular-nums">{formatCOP(courierCashCollected(deliveryTarget))}</p></div>
                )}
              </div>
              <DialogFooter>
                <Button disabled={pendingIds.has(deliveryTarget.id)}>{deliveryTarget.driver_handoff_at ? "Confirmar recaudo" : "Confirmar entrega"}</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Editar cobro */}
      <ChargeDialog
        key={`cobro-${chargeTarget?.id ?? "cerrado"}`}
        order={chargeTarget}
        onClose={() => setChargeTarget(null)}
        onSaved={(order) => {
          upsertOrder(order);
          setChargeTarget(null);
        }}
      />

      {/* Medio de pago */}
      <PaymentDialog
        key={`pago-${paymentTarget?.id ?? "cerrado"}`}
        order={paymentTarget}
        onClose={() => setPaymentTarget(null)}
        onSaved={(order) => {
          upsertOrder(order);
          setPaymentTarget(null);
        }}
      />

      {/* Consumos por pedido */}
      <OrderConsumptionDialog
        key={`insumos-${consumptionTarget?.id ?? "cerrado"}`}
        order={consumptionTarget}
        onOpenChange={(o) => { if (!o) setConsumptionTarget(null); }}
      />

      {/* Agregar producto a pedido */}
      <Dialog open={addItemTarget !== null} onOpenChange={(o) => { if (!o) setAddItemTarget(null); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader className="mb-4 pr-8">
            <DialogTitle className="text-lg">Agregar producto</DialogTitle>
            <DialogDescription>
              {addItemTarget ? `Pedido ${formatOrderNumber(addItemTarget.order_number)}` : ""}
              {!addItemProduct ? " · elige el producto que quieres añadir" : ""}
            </DialogDescription>
          </DialogHeader>

          {!addItemProduct ? (
            <div className="space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={addItemSearch}
                  onChange={(e) => setAddItemSearch(e.target.value)}
                  placeholder="Buscar producto…"
                  aria-label="Buscar producto"
                  className="pl-9 focus-visible:ring-2"
                  autoFocus
                />
              </div>
              <div className="-mr-1 max-h-[min(22rem,50dvh)] space-y-1.5 overflow-y-auto pr-2">
                {filteredAddItems.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">Sin resultados</p>
                ) : (
                  filteredAddItems.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={!p.is_available}
                      onClick={() => {
                        setAddItemProduct(p);
                        setAddItemQty(1);
                        setAddItemAddons({});
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors",
                        p.is_available ? "hover:border-primary hover:bg-muted/50" : "cursor-not-allowed opacity-60"
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{p.name}</span>
                        <span
                          className={cn(
                            "text-xs",
                            p.is_available ? "text-muted-foreground" : "font-medium text-destructive"
                          )}
                        >
                          {p.is_available ? formatCOP(p.price) : "Agotado"}
                        </span>
                      </span>
                      {p.is_available ? (
                        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
                          <Plus className="size-4" />
                        </span>
                      ) : null}
                    </button>
                  ))
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{addItemProduct.name}</p>
                  <p className="text-xs text-muted-foreground">{formatCOP(addItemProduct.price)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setAddItemProduct(null)}
                  className="text-xs text-muted-foreground underline"
                >
                  Cambiar
                </button>
              </div>

              <div className="space-y-2">
                <Label>Cantidad</Label>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Quitar uno"
                    onClick={() => setAddItemQty((q) => Math.max(1, q - 1))}
                  >
                    −
                  </Button>
                  <span className="w-10 text-center font-bold">{addItemQty}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Agregar uno"
                    onClick={() => setAddItemQty((q) => Math.min(50, q + 1))}
                  >
                    +
                  </Button>
                </div>
              </div>

              {addItemProduct.addons.length > 0 ? (
                <div className="space-y-2">
                  <Label>Adicionales · cantidad</Label>
                  <div className="space-y-1">
                    {addItemProduct.addons.map((a) => {
                      const qty = addItemAddons[a.id] ?? 0;
                      return (
                        <div
                          key={a.id}
                          className={cn(
                            "flex items-center justify-between gap-2 rounded-lg border p-2 text-sm",
                            a.available === false && "opacity-50"
                          )}
                        >
                          <span>
                            {a.name} · {formatCOP(a.price)}
                            {a.available === false ? " (agotado)" : ""}
                          </span>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="icon-sm"
                              aria-label={`Quitar ${a.name}`}
                              disabled={a.available === false || qty <= 0}
                              onClick={() =>
                                setAddItemAddons((prev) => {
                                  const next = { ...prev };
                                  if (qty <= 1) delete next[a.id];
                                  else next[a.id] = qty - 1;
                                  return next;
                                })
                              }
                            >
                              −
                            </Button>
                            <span className="w-7 text-center text-sm font-bold">{qty}</span>
                            <Button
                              type="button"
                              variant="outline"
                              size="icon-sm"
                              aria-label={`Agregar ${a.name}`}
                              disabled={a.available === false || qty >= 10}
                              onClick={() =>
                                setAddItemAddons((prev) => ({ ...prev, [a.id]: qty + 1 }))
                              }
                            >
                              +
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <div className="rounded-lg bg-muted p-3 text-center">
                <p className="text-xs text-muted-foreground">Subtotal del producto</p>
                <p className="text-xl font-bold text-price">{formatCOP(addItemCost())}</p>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <Button type="button" variant="outline" onClick={() => setAddItemProduct(null)}>
                  Volver
                </Button>
                <Button type="button" onClick={confirmAddItem} disabled={addingItem}>
                  {addingItem ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                  Agregar
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Quitar producto de un pedido */}
      <Dialog
        open={removeTarget !== null}
        onOpenChange={(o) => {
          if (!o && !removingItem) setRemoveTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          {removeTarget ? (
            <RemoveItemBody
              order={removeTarget.order}
              item={removeTarget.item}
              qty={removeQty}
              setQty={setRemoveQty}
              busy={removingItem}
              onCancel={() => setRemoveTarget(null)}
              onConfirm={confirmRemoveItem}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Cancelar con motivo */}
      <Dialog
        open={cancelTarget !== null}
        onOpenChange={(o) => {
          if (!o) setCancelTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              Cancelar pedido {cancelTarget ? formatOrderNumber(cancelTarget.order_number) : ""}
            </DialogTitle>
            <DialogDescription>
              El pedido sale del tablero y queda en el historial como cancelado.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="cancel-reason">Motivo (obligatorio)</Label>
            <Textarea
              id="cancel-reason"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Cliente canceló, dirección incorrecta…"
              rows={3}
              maxLength={200}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCancelTarget(null)}>
              Volver
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleCancel()}
              disabled={
                cancelReason.trim().length < 3 ||
                (cancelTarget !== null && pendingIds.has(cancelTarget.id))
              }
            >
              {cancelTarget && pendingIds.has(cancelTarget.id) ? (
                <Loader2 className="size-4 animate-spin" />
              ) : null}
              Cancelar pedido
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* --------------------------------- Tarjeta --------------------------------- */

function OrderCard({
  dedications,
  order,
  now,
  pending,
  deliveryFeeBusiness,
  couriers,
  onCourierSaved,
  dispatchEnabled,
  onAdvance,
  onToggleRetained,
  onEditCharge,
  onEditPayment,
  onAddItem,
  onRemoveItem,
  onConsumption,
  onCancel,
}: {
  dedications: ReturnType<typeof useDedications>;
  order: BoardOrder;
  now: number;
  pending: boolean;
  deliveryFeeBusiness: number;
  couriers?: CourierOption[];
  onCourierSaved: () => Promise<void>;
  dispatchEnabled?: boolean;
  onAdvance: (order: BoardOrder, next: OrderStatus) => void;
  onToggleRetained: (order: BoardOrder) => void;
  onEditCharge: (order: BoardOrder) => void;
  onEditPayment: (order: BoardOrder) => void;
  onAddItem: (order: BoardOrder) => void;
  onRemoveItem: (order: BoardOrder, item: BoardItem) => void;
  onConsumption: (order: BoardOrder) => void;
  onCancel: (order: BoardOrder) => void;
}) {
  const mins = elapsedMinutes(order.created_at, now);
  const late = mins >= MINS_WARNING;
  const next = nextStatusFor(order.status, order.delivery_type);
  const isDelivery = order.delivery_type === "DOMICILIO";
  const canAddItems = order.status === "PENDIENTE" || order.status === "CONFIRMADO";
  const hasAdjustment = Number(order.final_adjustment ?? 0) !== 0;
  const phoneHref = order.customer_phone ? `tel:${order.customer_phone.replace(/[^0-9+]/g, "")}` : null;

  return (
    <article
      aria-busy={pending}
      className={cn(
        "space-y-2.5 rounded-lg border bg-card p-3 text-sm shadow-sm",
        late && order.status === "PENDIENTE" && "border-red-300 ring-1 ring-red-200 dark:border-red-500/60 dark:ring-red-500/30"
      )}
    >
      <header className="flex items-center justify-between gap-2">
        <span className="text-base font-extrabold">{formatOrderNumber(order.order_number)}</span>
        <span className={cn("flex items-center gap-1 text-xs", late ? "font-bold text-red-600 dark:text-red-400" : "text-muted-foreground")}>
          {late ? <TriangleAlert className="size-3.5" /> : <Clock className="size-3.5" />}
          hace {mins} min
        </span>
      </header>

      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold uppercase">
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded px-1.5 py-0.5",
            order.origin === "WEB"
              ? "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"
              : "bg-muted text-muted-foreground"
          )}
        >
          {order.origin === "WEB" ? <Store className="size-3" /> : null}
          {order.origin === "WEB" ? "Web" : "Manual"}
        </span>
        <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-muted-foreground">
          {isDelivery ? <Truck className="size-3" /> : null}
          {DELIVERY_LABEL[order.delivery_type] ?? order.delivery_type}
        </span>
        {order.free_delivery ? (
          <span
            className="inline-flex items-center gap-1 rounded bg-pink-100 px-1.5 py-0.5 font-semibold text-pink-800 dark:bg-pink-500/15 dark:text-pink-300"
            title="Domicilio gratis por promoción: el cliente no paga domicilio."
          >
            Domicilio gratis
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => onEditPayment(order)}
          disabled={pending}
          title="Cambiar medio de pago"
          aria-label={`Medio de pago: ${paymentLabel(order.payment_method)}. Cambiar`}
          className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground disabled:opacity-60"
        >
          <PaymentIcons method={order.payment_method} />
          {paymentLabel(order.payment_method)}
          <Pencil className="size-2.5 opacity-60" aria-hidden />
        </button>
      </div>

      <div className="space-y-0.5 rounded-md bg-muted/60 p-2">
        <p className="font-semibold">{order.customer_name}</p>
        {phoneHref ? (
          <a
            href={phoneHref}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
          >
            <Phone className="size-3" />
            {order.customer_phone}
          </a>
        ) : null}
        {order.customer_address ? (
          <p className="text-xs text-muted-foreground">{order.customer_address}</p>
        ) : null}
      </div>

      <ul className="space-y-1 text-[13px]">
        {order.items?.map((item) => (
          <li key={item.id} className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="font-bold">{item.quantity}×</span>{" "}
              {item.product_name}
              {item.is_gift ? (
                <span className="ml-1.5 rounded bg-pink-100 px-1 text-[10px] font-bold uppercase text-pink-800 dark:bg-pink-500/15 dark:text-pink-300">
                  🎁 Regalo
                </span>
              ) : null}
              {item.order_item_addons?.length > 0 ? (
                <span className="block pl-4 text-xs text-muted-foreground">
                  +{" "}
                  {item.order_item_addons
                    .map((a) =>
                      addonLabel({
                        id: a.addon_id ?? a.addon_name,
                        name: a.addon_name,
                        price: a.addon_price,
                        quantity: a.quantity,
                        target: a.target as "EACH" | "HAMBURGUESA" | "PERRO" | undefined,
                      })
                    )
                    .join(", ")}
                </span>
              ) : null}
            </div>
            {canAddItems && maxRemovable(order, item) >= 1 ? (
              <button
                type="button"
                onClick={() => onRemoveItem(order, item)}
                disabled={pending}
                title="Quitar producto"
                aria-label={`Quitar ${item.product_name} del pedido`}
                className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
              >
                <Trash2 className="size-3.5" />
              </button>
            ) : null}
          </li>
        ))}
      </ul>

      {order.notes ? (
        <p className="rounded-md border border-amber-200 bg-amber-50 p-1.5 text-xs italic text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          “{order.notes}”
        </p>
      ) : null}

      <KitchenTicket order={order} courier={order.courier_external ? order.delivery_external_provider ?? "Externo" : couriers?.find(c => c.id === order.courier_id)?.name} />
      <OrderDedication order={order} board={dedications} />
      {/* Cobro */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5">
            <span className="text-base font-bold tabular-nums">{formatCOP(Number(order.total))}</span>
            {hasAdjustment ? (
              <span
                className="rounded bg-amber-100 px-1 text-[10px] font-bold uppercase text-amber-800 dark:bg-amber-500/15 dark:text-amber-300"
                title={`Valor final editado (ajuste de ${formatCOP(Number(order.final_adjustment))}). Solo aplica en la web, no se envía a WhatsApp.`}
              >
                Ajustado
              </span>
            ) : null}
          </p>
          {isDelivery ? (
            <p className="text-xs text-muted-foreground">
              {order.delivery_fee_pending ? "Domicilio por definir · editar cobro" :
                order.delivery_subsidy != null ? `Domicilio gratis · Tetsu cubre ${formatCOP(order.delivery_subsidy)}` :
                  order.free_delivery ? "Domicilio gratis · definir pago del repartidor" : Number(order.delivery_fee) > 0
                    ? `Incluye domicilio ${formatCOP(Number(order.delivery_fee))}`
                    : "Sin cargo de domicilio"}
            </p>
          ) : null}
          {order.payment_method === "MIXTO" ? (
            <p className="text-xs font-medium text-muted-foreground tabular-nums">
              Efectivo {formatCOP(Number(order.cash_amount ?? 0))} · Transferencia{" "}
              {formatCOP(Number(order.transfer_amount ?? 0))}
            </p>
          ) : null}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onEditCharge(order)}
          disabled={pending}
        >
          <Pencil className="size-3.5" />
          Editar cobro
        </Button>
      </div>

      {isDelivery && !order.courier_id && Number(order.delivery_fee) > 0 ? (
        <button
          type="button"
          onClick={() => onToggleRetained(order)}
          disabled={pending}
          aria-pressed={order.delivery_fee_retained}
          className={cn(
            "flex min-h-8 w-full items-center gap-1.5 rounded-md px-2 text-xs font-semibold transition-colors disabled:opacity-60",
            order.delivery_fee_retained
              ? "bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300"
              : "bg-muted text-muted-foreground hover:bg-muted/70"
          )}
          title="Cambiar quién cobra el domicilio"
        >
          <Truck className="size-3.5" />
          {order.delivery_fee_retained
            ? `Domicilio retenido por la empresa: ${formatCOP(deliveryFeeBusiness)}`
            : "Domicilio de repartidor externo"}
        </button>
      ) : null}

      {isDelivery && <div className="flex flex-wrap items-center gap-2 rounded-xl bg-orange-500/10 p-3 text-sm font-medium">
        <Badge variant="secondary">{order.driver_handoff_at ? "Entregado" : phaseLabel(order.delivery_assignments?.find(j => j.status === "ASSIGNED"), order.status, order.courier_external)}</Badge>
        {order.courier_id && <span>Domiciliario · {couriers?.find(c => c.id === order.courier_id)?.name ?? "Asignado"}</span>}
        {order.driver_handoff_at && order.status === "EN_CAMINO" && <strong>Entregado al cliente · Confirmar recaudo en caja</strong>}
      </div>}
      {isDelivery && !order.driver_handoff_at && order.courier_id && !order.courier_external && <AssignmentPush order={order.id} driver={order.courier_id}/>}
      {isDelivery && !order.driver_handoff_at && couriers && (
        <CourierAssignment key={`${order.courier_id ?? order.courier_external}-${order.courier_rate}-${order.delivery_external_provider}-${order.delivery_external_cost}`}
          orderId={order.id} courierId={order.courier_id} external={order.courier_external}
          providerName={order.delivery_external_provider} externalCost={order.delivery_external_cost}
          customerFee={Number(order.delivery_fee)}
          offered={order.delivery_offer_open}
          canOffer={dispatchEnabled && order.status === "LISTO" && !order.courier_id && !order.courier_external}
          fee={Number(order.courier_rate ?? order.delivery_subsidy ?? order.delivery_fee)} couriers={couriers} disabled={pending} onSaved={onCourierSaved} />
      )}

      {/* Acciones */}
      <footer className="flex items-center gap-1.5 pt-1">
        {canAddItems ? (
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => onAddItem(order)}
            disabled={pending}
            aria-label="Agregar producto a este pedido"
            title="Agregar producto"
          >
            <Plus className="size-4" />
          </Button>
        ) : null}
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => onConsumption(order)}
          disabled={pending}
          aria-label="Ajustar insumos de este pedido"
          title="Ajustar insumos"
        >
          <SlidersHorizontal className="size-4" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => onCancel(order)}
          disabled={pending}
          aria-label="Cancelar pedido"
          title="Cancelar pedido"
          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
        >
          <X className="size-4" />
        </Button>
        {next ? (
          <Button
            type="button"
            className="ml-auto"
            onClick={() => onAdvance(order, next)}
            disabled={pending}
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : null}
            {next === "ENTREGADO" && isDelivery ? (order.driver_handoff_at ? "Confirmar recaudo" : "Marcar entregado") : ADVANCE_LABEL[next] ?? ORDER_STATUS_META[next].label}
          </Button>
        ) : null}
      </footer>
    </article>
  );
}

/* --------------------------- Quitar un producto --------------------------- */

/**
 * Contenido del diálogo para quitar un producto (o parte de sus unidades) de un
 * pedido. Muestra cómo cambia el total antes de confirmar.
 */
function RemoveItemBody({
  order,
  item,
  qty,
  setQty,
  busy,
  onCancel,
  onConfirm,
}: {
  order: BoardOrder;
  item: BoardItem;
  qty: number;
  setQty: (qty: number) => void;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const max = maxRemovable(order, item);
  const unit = lineUnitValue(item);
  const amount = unit * qty;
  const newTotal = Math.max(0, Number(order.total) - amount);
  const removesAll = qty >= item.quantity;

  return (
    <>
      <DialogHeader className="mb-4 pr-8">
        <DialogTitle className="text-lg">Quitar producto</DialogTitle>
        <DialogDescription>
          Pedido {formatOrderNumber(order.order_number)}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        <div className="rounded-lg border p-3">
          <p className="font-semibold">{item.product_name}</p>
          <p className="text-xs text-muted-foreground">
            {item.quantity} en el pedido
            {unit > 0 ? ` · ${formatCOP(unit)} c/u` : ""}
          </p>
          {item.order_item_addons?.length > 0 ? (
            <p className="mt-1 text-xs text-muted-foreground">
              + {item.order_item_addons.map((a) => a.addon_name).join(", ")}
            </p>
          ) : null}
        </div>

        {max > 1 ? (
          <div className="space-y-2">
            <Label>¿Cuántas unidades quitar?</Label>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Quitar una unidad menos"
                disabled={qty <= 1 || busy}
                onClick={() => setQty(Math.max(1, qty - 1))}
              >
                −
              </Button>
              <span className="w-10 text-center font-bold">{qty}</span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Quitar una unidad más"
                disabled={qty >= max || busy}
                onClick={() => setQty(Math.min(max, qty + 1))}
              >
                +
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={qty >= max || busy}
                onClick={() => setQty(max)}
              >
                Todas
              </Button>
            </div>
          </div>
        ) : null}

        <div className="space-y-1 rounded-lg bg-muted p-3 text-sm">
          <div className="flex justify-between text-muted-foreground">
            <span>Total actual</span>
            <span className="tabular-nums">{formatCOP(Number(order.total))}</span>
          </div>
          {amount > 0 ? (
            <div className="flex justify-between text-muted-foreground">
              <span>Se descuenta</span>
              <span className="tabular-nums">− {formatCOP(amount)}</span>
            </div>
          ) : null}
          <div className="flex justify-between border-t pt-1 font-bold">
            <span>Nuevo total</span>
            <span className="tabular-nums text-price">{formatCOP(newTotal)}</span>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
            Cancelar
          </Button>
          <Button type="button" variant="destructive" onClick={onConfirm} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
            {removesAll ? "Quitar producto" : `Quitar ${qty}`}
          </Button>
        </div>
      </div>
    </>
  );
}

/* ----------------------------- Medio de pago ------------------------------ */

function PaymentIcons({ method }: { method: string }) {
  if (method === "MIXTO") {
    return (
      <>
        <Banknote className="size-3" aria-hidden />
        <Landmark className="size-3" aria-hidden />
      </>
    );
  }
  return method === "TRANSFERENCIA" ? (
    <Landmark className="size-3" aria-hidden />
  ) : (
    <Banknote className="size-3" aria-hidden />
  );
}

const PAYMENT_OPTIONS: { value: PaymentMethod; label: string }[] = [
  { value: "EFECTIVO", label: "Efectivo" },
  { value: "TRANSFERENCIA", label: "Transferencia" },
  { value: "MIXTO", label: "Mixto" },
];

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Cambia el medio de pago de un pedido (solo mientras sigue activo). En mixto
 * se indica cuánto paga en efectivo y cuánto por transferencia: al escribir
 * uno, el otro se completa solo para que siempre sumen el total. El servidor
 * recibe únicamente el efectivo y calcula la transferencia.
 */
function PaymentDialog({
  order,
  onClose,
  onSaved,
}: {
  order: BoardOrder | null;
  onClose: () => void;
  onSaved: (order: BoardOrder) => void;
}) {
  const [method, setMethod] = useState<PaymentMethod>(
    () => (order?.payment_method as PaymentMethod | undefined) ?? "EFECTIVO"
  );
  const [cash, setCash] = useState(() => (order?.cash_amount != null ? String(order.cash_amount) : ""));
  const [transfer, setTransfer] = useState(() =>
    order?.transfer_amount != null ? String(order.transfer_amount) : ""
  );
  const [saving, setSaving] = useState(false);

  if (!order) return null;
  const o = order;
  const total = Number(o.total);
  const cashNum = Number(cash);
  const transferNum = Number(transfer);

  const mixedValid =
    cash !== "" && Number.isFinite(cashNum) && cashNum > 0 && cashNum < total &&
    Number.isFinite(transferNum) && transferNum > 0;
  const valid = method !== "MIXTO" || mixedValid;
  const unchanged =
    method === o.payment_method &&
    (method !== "MIXTO" || (mixedValid && cashNum === Number(o.cash_amount)));

  function setCashAmount(value: string) {
    setCash(value);
    const n = Number(value);
    setTransfer(value === "" || !Number.isFinite(n) ? "" : String(round2(total - n)));
  }

  function setTransferAmount(value: string) {
    setTransfer(value);
    const n = Number(value);
    setCash(value === "" || !Number.isFinite(n) ? "" : String(round2(total - n)));
  }

  async function handleSave() {
    if (!valid || saving) return;
    if (unchanged) {
      onClose();
      return;
    }

    setSaving(true);
    const res = await updatePaymentMethod(
      o.id,
      method,
      method === "MIXTO" ? cashNum : undefined
    );
    setSaving(false);

    if (res.error) {
      toast.error(res.error);
      return;
    }

    toast.success(
      `Pedido ${formatOrderNumber(o.order_number)}: pago ${paymentLabel(method).toLowerCase()}`
    );
    onSaved({
      ...o,
      payment_method: res.payment?.payment_method ?? method,
      cash_amount: res.payment?.cash_amount ?? null,
      transfer_amount: res.payment?.transfer_amount ?? null,
    });
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Medio de pago · {formatOrderNumber(o.order_number)}</DialogTitle>
          <DialogDescription>
            Se puede cambiar hasta antes de entregar el pedido: al entregarlo la venta entra a caja con este medio.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSave();
          }}
        >
          <div role="radiogroup" aria-label="Medio de pago" className="grid grid-cols-3 gap-2">
            {PAYMENT_OPTIONS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={method === value}
                onClick={() => setMethod(value)}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-1 rounded-lg border px-2 py-2 text-xs font-semibold transition-colors",
                  method === value
                    ? "border-primary bg-primary/10 text-primary"
                    : "text-muted-foreground hover:border-foreground/30"
                )}
              >
                <span className="flex items-center gap-1">
                  <PaymentIcons method={value} />
                </span>
                {label}
              </button>
            ))}
          </div>

          {method === "MIXTO" ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="pay-cash">Efectivo</Label>
                  <Input
                    id="pay-cash"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    value={cash}
                    onChange={(e) => setCashAmount(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pay-transfer">Transferencia</Label>
                  <Input
                    id="pay-transfer"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    value={transfer}
                    onChange={(e) => setTransferAmount(e.target.value)}
                  />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <p
                  className={cn(
                    "text-xs",
                    cash !== "" && !mixedValid ? "text-destructive" : "text-muted-foreground"
                  )}
                >
                  {cash !== "" && !mixedValid
                    ? "Cada parte debe ser mayor que 0 y sumar el total."
                    : "Al escribir una parte, la otra se completa sola."}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCashAmount(String(Math.round(total / 2)))}
                >
                  50 / 50
                </Button>
              </div>
            </div>
          ) : null}

          <div className="flex items-center justify-between rounded-lg bg-muted px-3 py-2.5">
            <span className="text-sm text-muted-foreground">Total a cobrar</span>
            <span className="text-lg font-bold tabular-nums text-price">{formatCOP(total)}</span>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!valid || saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              Guardar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------ Editar cobro ------------------------------ */

function ChargeDialog({
  order,
  onClose,
  onSaved,
}: {
  order: BoardOrder | null;
  onClose: () => void;
  onSaved: (order: BoardOrder) => void;
}) {
  const [subtotal, setSubtotal] = useState(() => String(order?.subtotal ?? ""));
  const [fee, setFee] = useState(() => order?.delivery_fee_pending ? "" : String(order?.delivery_fee ?? ""));
  const [covered, setCovered] = useState(!!order?.free_delivery || order?.delivery_subsidy != null);
  const [subsidy, setSubsidy] = useState(String(order?.delivery_subsidy ?? ""));
  const [finalValue, setFinalValue] = useState(() => String(order?.total ?? ""));
  const [finalTouched, setFinalTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!order) return null;
  const o = order;
  const isDelivery = o.delivery_type === "DOMICILIO";

  const subtotalNum = Number(subtotal);
  const feeNum = isDelivery && covered ? 0 : isDelivery ? Number(fee) : Number(o.delivery_fee);
  const finalNum = Number(finalValue);
  const valid =
    subtotal !== "" && Number.isFinite(subtotalNum) && subtotalNum >= 0 &&
    Number.isFinite(feeNum) && feeNum >= 0 &&
    (!isDelivery || (covered ? subsidy !== "" && Number(subsidy) >= 0 : fee !== "")) &&
    (!finalTouched || (finalValue !== "" && Number.isFinite(finalNum) && finalNum >= 0));

  const base = subtotalNum + feeNum;
  // Mismo cálculo que updateOrderTotals: sin tocar el valor final se conserva
  // el ajuste (con tope para no dejar el total negativo).
  const previewTotal = finalTouched
    ? finalNum
    : base - Math.min(Number(o.final_adjustment ?? 0), base);

  async function handleSave() {
    if (!valid || saving) return;
    const patch: { subtotal?: number; deliveryFee?: number; finalValue?: number; subsidy?: number | null } = {};
    if (subtotalNum !== Number(o.subtotal)) patch.subtotal = subtotalNum;
    if (isDelivery && (o.delivery_fee_pending || feeNum !== Number(o.delivery_fee))) patch.deliveryFee = feeNum;
    if (isDelivery && (covered ? Number(subsidy) : null) !== (o.delivery_subsidy ?? null)) {
      patch.subsidy = covered ? Number(subsidy) : null;
    }
    if (finalTouched && (finalNum !== Number(o.total) || Object.keys(patch).length > 0)) {
      patch.finalValue = finalNum;
    }

    if (Object.keys(patch).length === 0) {
      onClose();
      return;
    }

    setSaving(true);
    const res = await updateOrderTotals(o.id, patch);
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }

    toast.success(`Cobro del pedido ${formatOrderNumber(o.order_number)}: ${formatCOP(res.total ?? previewTotal)}`);
    // En un pago mixto el efectivo se recalcula con el nuevo total; si la
    // transferencia ya cubre todo, el pedido pasa a Transferencia.
    if (res.payment && res.payment.payment_method !== o.payment_method) {
      toast.info(
        `El medio de pago pasó a ${paymentLabel(res.payment.payment_method)}: la transferencia ya cubre el total.`
      );
    }
    onSaved({
      ...o,
      ...(res.payment ?? {}),
      subtotal: res.subtotal ?? o.subtotal,
      delivery_fee: res.delivery_fee ?? o.delivery_fee,
      delivery_fee_pending: patch.deliveryFee !== undefined ? false : o.delivery_fee_pending,
      delivery_subsidy: covered ? Number(subsidy) : null,
      courier_rate: o.courier_id ? feeNum + (covered ? Number(subsidy) : 0) : null,
      final_adjustment: res.final_adjustment ?? o.final_adjustment,
      total: res.total ?? o.total,
    });
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Editar cobro · {formatOrderNumber(o.order_number)}</DialogTitle>
          <DialogDescription>
            El ajuste del valor final solo se ve en el panel; el mensaje de WhatsApp conserva los valores originales.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSave();
          }}
        >
          <div className={isDelivery ? "grid grid-cols-2 gap-4" : undefined}>
            <div className="space-y-1.5">
              <Label htmlFor="charge-subtotal">Subtotal de productos</Label>
              <Input
                id="charge-subtotal"
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={subtotal}
                onChange={(e) => setSubtotal(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">Bájalo si regalas un producto.</p>
            </div>

            {isDelivery ? (
              <div className="space-y-1.5">
                <Label htmlFor="charge-fee">Domicilio al cliente</Label>
                <Input
                  id="charge-fee"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={covered ? "0" : fee}
                  disabled={covered}
                  placeholder="Por definir"
                  onChange={(e) => setFee(e.target.value)}
                />
              </div>
            ) : null}
          </div>

          {isDelivery && <div className="space-y-2 rounded-lg border p-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={covered} disabled={o.free_delivery}
                onChange={(event) => setCovered(event.target.checked)} /> Tetsu cubre el domicilio
            </label>
            {covered && <label className="grid gap-1 text-sm">Pago acordado al repartidor
              <Input type="number" min="0" max="1000000" step="0.01" required value={subsidy}
                onChange={(event) => setSubsidy(event.target.value)} placeholder="Valor en COP" />
            </label>}
          </div>}
          <div className="space-y-1.5">
            <Label htmlFor="charge-final">Valor final a cobrar (opcional)</Label>
            <Input
              id="charge-final"
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={finalTouched ? finalValue : String(previewTotal)}
              onChange={(e) => {
                setFinalTouched(true);
                setFinalValue(e.target.value);
              }}
            />
            <p className="text-xs text-muted-foreground">
              Escríbelo solo si acordaste un total distinto con el cliente.
            </p>
          </div>

          <div className="flex items-center justify-between rounded-lg bg-muted px-3 py-2.5">
            <span className="text-sm text-muted-foreground">Total a cobrar</span>
            <span className="text-lg font-bold tabular-nums text-price">
              {valid ? formatCOP(previewTotal) : "—"}
            </span>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!valid || saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              Guardar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ----------------------- Editor de consumos por pedido ----------------------- */

function OrderConsumptionDialog({
  order,
  onOpenChange,
}: {
  order: BoardOrder | null;
  onOpenChange: (open: boolean) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [items, setItems] = useState<ConsumptionBreakDownItem[]>([]);
  const [, startTransition] = useTransition();

  useEffect(() => {
    if (!order) return;
    let cancelled = false;
    getOrderConsumptionBreakdown(order.id).then((res) => {
      if (cancelled) return;
      setLoading(false);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      setItems(res.items ?? []);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.id]);

  if (!order) return null;

  const o = order;
  // El inventario se descuenta al pasar a EN_PREPARACION; después ya no se ajusta.
  const locked = o.status !== "PENDIENTE" && o.status !== "CONFIRMADO";

  async function handleSave() {
    setSaving(true);
    const payload = items.map((i) => ({ inventoryItemId: i.inventoryItemId, quantity: i.overrideQty ?? i.autoNeeded }));
    const res = await saveOrderConsumptionOverrides(o.id, payload);
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success("Consumos del pedido actualizados");
    startTransition(() => onOpenChange(false));
  }

  function setQty(index: number, value: string) {
    const num = value === "" ? 0 : Number(value);
    setItems((prev) =>
      prev.map((it, i) => (i === index ? { ...it, overrideQty: isNaN(num) ? 0 : num } : it))
    );
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            Insumos del pedido {formatOrderNumber(order.order_number)}
          </DialogTitle>
          <DialogDescription>
            {locked
              ? "Los insumos de este pedido ya se descontaron del inventario al pasar a preparación."
              : "Ajusta cuánto se descuenta de cada insumo (ej. “sin tomate” → 0). El descuento se aplica al pasar el pedido a preparación."}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Calculando consumos…
          </div>
        ) : items.length === 0 ? (
          <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
            Este pedido no tiene consumos de insumos configurados.
          </p>
        ) : (
          <div className="space-y-1.5">
            {items.map((it, i) => {
              const value = it.overrideQty ?? it.autoNeeded;
              const changed = it.overrideQty !== null && it.overrideQty !== it.autoNeeded;
              return (
                <div
                  key={it.inventoryItemId}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm",
                    changed && "border-primary/50 bg-primary/5"
                  )}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-medium">{it.name}</span>
                      <span className="text-xs text-muted-foreground">
                        ({it.unit})
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {it.references.join(" · ") || "Insumo"}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-muted-foreground">Auto: {it.autoNeeded}</span>
                    <Input
                      type="number"
                      min={0}
                      step="any"
                      value={value}
                      onChange={(e) => setQty(i, e.target.value)}
                      className="h-8 w-20 text-right"
                      aria-label={`Cantidad de ${it.name}`}
                      disabled={locked}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {!loading && items.length > 0 && !locked ? (
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cerrar
            </Button>
            <Button type="button" onClick={handleSave} disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              Guardar consumos
            </Button>
          </DialogFooter>
        ) : !loading ? (
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cerrar
            </Button>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
