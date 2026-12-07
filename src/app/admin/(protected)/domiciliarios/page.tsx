import Link from "next/link";
import { Download, MapPin, Smartphone, Truck, Users, Wallet } from "lucide-react";
import { CourierDirectory } from "@/components/admin/courier-directory";
import { CourierSettlementCutoff } from "@/components/admin/courier-settlement-cutoff";
import { ExternalDeliveriesSummary } from "@/components/admin/external-deliveries-summary";
import { CourierSettlementCard } from "@/components/admin/courier-settlements";
import { DeliveryProviderControls } from "@/components/admin/delivery-provider-controls";
import { DeliveryPricingPanel } from "@/components/admin/delivery-pricing-panel";
import { DeliveryTrackingRefresh } from "@/components/admin/delivery-tracking-refresh";
import { DeliveryLiveLocation } from "@/components/admin/orders/delivery-live-location";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { checkStaff } from "@/features/auth/guard";
import { listCourierSettlements, listPendingDeliveryCounts } from "@/features/couriers/queries";
import { pendingDeliveryCount, settlementTotals } from "@/features/couriers/types";
import { bogotaToday } from "@/lib/bogota";
import { formatPaymentCOP } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Domiciliarios · TETSU BURGER Admin" };
export const dynamic = "force-dynamic";

export default async function CouriersPage() {
  const supabase = await createClient();
  const [staff, couriers, orders, { settlements, unavailable }, pendingCounts, dispatchFlags] = await Promise.all([
    checkStaff(),
    supabase.from("couriers").select("*").order("name"),
    supabase.from("orders").select("id, order_number, status, courier_id, courier_external")
      .eq("delivery_type", "DOMICILIO")
      .in("status", ["LISTO", "EN_CAMINO"])
      .or("courier_id.not.is.null,courier_external.eq.true").order("order_number", { ascending: false }),
    listCourierSettlements(),
    listPendingDeliveryCounts(),
    supabase.from("settings").select("key,value").in("key", [
      "delivery_module_enabled", "delivery_driver_app_enabled", "delivery_live_tracking_enabled", "delivery_push_enabled",
    ]),
  ]);
  const flags = new Map(dispatchFlags.data?.map(({ key, value }) => [key, value]));
  const dispatchEnabled = flags.has("delivery_module_enabled") && flags.has("delivery_driver_app_enabled")
    ? flags.get("delivery_module_enabled") === true && flags.get("delivery_driver_app_enabled") === true
    : undefined;
  const trackingEnabled = flags.get("delivery_module_enabled") === true && flags.get("delivery_live_tracking_enabled") === true;
  const onTheWay = (orders.data ?? []).filter((order) => order.status === "EN_CAMINO");
  const waiting = (orders.data ?? []).filter((order) => order.status === "LISTO");
  const trackedOrderIds = onTheWay.filter((order) => order.courier_id).map((order) => order.id);
  const tracking = trackingEnabled && trackedOrderIds.length ? await supabase.from("delivery_assignments")
    .select("id,order_id").eq("status", "ASSIGNED").in("order_id", trackedOrderIds) : null;
  const trackingByOrder = new Map(tracking?.data?.map((job) => [job.order_id, job.id]));
  if (couriers.error) {
    console.error("No se pudo consultar el directorio de domiciliarios", couriers.error.code);
  }
  if (orders.error) {
    console.error("No se pudieron consultar los pedidos en reparto", orders.error.code);
  }
  const failedQueries = [
    couriers.error && "el directorio",
    orders.error && "los pedidos en camino",
    unavailable && "las liquidaciones",
  ].filter(Boolean);
  const inTransit: Record<string, number> = {};
  for (const order of onTheWay) {
    if (order.courier_id) inTransit[order.courier_id] = (inTransit[order.courier_id] ?? 0) + 1;
  }
  const payable = settlements.reduce((sum, row) => sum + settlementTotals(row).payable, 0);
  const team = couriers.data ?? [];
  const today = bogotaToday();
  const pendingByCourier = pendingCounts && Object.fromEntries(
    Object.entries(pendingCounts).map(([id, days]) => [id, pendingDeliveryCount(days, today)])
  );
  const metrics = [
    { label: "Domiciliarios activos", value: couriers.error ? "—" : String(team.filter((row) => row.active).length), detail: `${team.length} registrados`, icon: Users },
    { label: "Pedidos en camino", value: orders.error ? "—" : String(onTheWay.length), detail: `${waiting.length} por salir`, icon: Truck },
    { label: "Por pagar", value: unavailable ? "—" : formatPaymentCOP(payable), detail: "De liquidaciones generadas", icon: Wallet },
    { label: "Cuentas de app", value: couriers.error ? "—" : String(team.filter((row) => row.auth_user_id).length),
      detail: `${team.filter((row) => row.active && row.auth_user_id && row.available).length} disponibles`, icon: Smartphone },
  ];

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 p-4 lg:space-y-6 lg:p-6">
      <PageHeader
        title="Domiciliarios"
        description="Gestiona el equipo de reparto, el acceso a la app y los saldos de cada entrega."
      />
      {failedQueries.length > 0 && (
        <p role="alert" className="rounded-lg border p-4">No se pudieron cargar todos los datos de reparto. Falló la consulta de {failedQueries.join(", ")}.</p>
      )}
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {metrics.map(({ label, value, detail, icon: Icon }) => (
              <div key={label} className="space-y-2 rounded-2xl border bg-card p-3 shadow-sm sm:p-4">
                <span className="inline-flex size-9 items-center justify-center rounded-xl bg-muted text-muted-foreground"><Icon className="size-4" aria-hidden /></span>
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd>
                  <span className="block break-words text-xl font-semibold tabular-nums sm:text-2xl">{value}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{detail}</span>
                </dd>
              </div>
            ))}
          </dl>
        <Tabs defaultValue="equipo" className="gap-4">
          <TabsList aria-label="Secciones de Domiciliarios" className="h-10 w-full justify-start gap-1 sm:w-fit">
            <TabsTrigger value="equipo" className="px-2 sm:px-4"><Users className="hidden sm:block" /> Equipo</TabsTrigger>
            <TabsTrigger value="liquidaciones" className="px-2 sm:px-4"><Wallet className="hidden sm:block" /> Liquidaciones</TabsTrigger>
            <TabsTrigger value="seguimiento" className="px-2 sm:px-4"><MapPin className="hidden sm:block" /> Seguimiento</TabsTrigger>
          </TabsList>
          <TabsContent value="equipo" className="space-y-4">
            {!couriers.error && <CourierDirectory couriers={team} inTransit={inTransit} pendingCounts={pendingByCourier} canEdit={!!staff.isAdmin}
              dispatchEnabled={dispatchEnabled} pricing={staff.isAdmin ? <DeliveryPricingPanel /> : undefined} />}
          </TabsContent>
          <TabsContent value="seguimiento" className="space-y-4">
            <section className="overflow-hidden rounded-2xl border bg-card">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4 sm:p-5">
                <div>
                  <h2 className="text-lg font-semibold">Pedidos en reparto</h2>
                  <p className="text-sm text-muted-foreground">{onTheWay.length} en camino · {waiting.length} por salir · GPS {trackingEnabled ? "activo" : "desactivado"}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <DeliveryTrackingRefresh />
                  {staff.isAdmin && flags.get("delivery_module_enabled") === true &&
                    flags.has("delivery_live_tracking_enabled") && flags.has("delivery_push_enabled") && (
                    <DeliveryProviderControls tracking={trackingEnabled} push={flags.get("delivery_push_enabled") === true} />
                  )}
                  <Button variant="outline" size="sm" asChild><Link href="/admin/pedidos">Abrir tablero</Link></Button>
                </div>
              </div>
              {tracking?.error && <p role="alert" className="px-4 pt-3 text-muted-foreground">No se pudo cargar el GPS de los pedidos.</p>}
              {!orders.error && !onTheWay.length && !waiting.length && <div className="grid justify-items-center gap-2 px-4 py-10 text-center">
                <Truck className="size-7 text-muted-foreground" aria-hidden />
                <p className="font-medium">No hay pedidos asignados en reparto</p>
                <p className="text-muted-foreground">Los pedidos listos con domiciliario y los que ya salieron aparecen aquí.</p>
              </div>}
              <ul className="grid gap-3 p-4 empty:hidden sm:p-5 lg:grid-cols-2">
                {[...onTheWay, ...waiting].map((order) => {
                  const assignmentId = trackingByOrder.get(order.id);
                  const courier = team.find((row) => row.id === order.courier_id);
                  return (
                    <li key={order.id} className="min-w-0 space-y-3 rounded-xl border p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold">Pedido #{order.order_number}</p>
                          <p className="text-muted-foreground">{courier?.name ?? (order.courier_external ? "Servicio externo" : "Domiciliario")}</p>
                        </div>
                        <Badge variant={order.status === "EN_CAMINO" ? "secondary" : "outline"}>{order.status === "EN_CAMINO" ? "En camino" : "Por salir"}</Badge>
                      </div>
                      {assignmentId && <DeliveryLiveLocation key={assignmentId} assignmentId={assignmentId} />}
                    </li>
                  );
                })}
              </ul>
            </section>
          </TabsContent>
          <TabsContent value="liquidaciones" className="space-y-4">
          <section className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border bg-card p-4 sm:p-5">
              <div>
                <h2 className="text-lg font-semibold">Corte de reparto</h2>
                <p className="text-muted-foreground">Consulta las tarifas de cada entrega, los pagos registrados y el saldo pendiente.</p>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <CourierSettlementCutoff today={bogotaToday()} couriers={team.map(({ id, name }) => ({ id, name }))} counts={couriers.error ? null : pendingCounts} />
                <Button asChild variant="outline"><Link href="/admin/export/domiciliarios"><Download className="size-4" /> Exportar CSV</Link></Button>
              </div>
            </div>
            {!unavailable && settlements.length === 0 && <p className="rounded-2xl border border-dashed p-6 text-center text-muted-foreground">Aún no hay liquidaciones registradas.</p>}
            {settlements.map((row) => <CourierSettlementCard key={row.id} row={row} />)}
          </section>
          <ExternalDeliveriesSummary />
          </TabsContent>
        </Tabs>
    </div>
  );
}
