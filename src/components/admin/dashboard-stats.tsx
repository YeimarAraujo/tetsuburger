"use client";

import { percent } from "@/lib/restaurant-metrics";

import Link from "next/link";
import {
  Banknote,
  Clock,
  CreditCard,
  DollarSign,
  ShoppingCart,
  TrendingDown,
  TrendingUp,
  Wallet,
  AlertTriangle,
} from "lucide-react";
import { formatCOP } from "@/lib/format";
import { paymentLabel } from "@/lib/payments";
import type { OpenStatus } from "@/lib/business-hours";
import { ORDER_STATUS_META } from "@/lib/order-status";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { KpiCard } from "@/components/admin/kpi-card";
import { DashboardQuickActions } from "@/components/admin/dashboard-quick-actions";
import { TodayOrdersDialog } from "@/components/admin/today-orders-dialog";
import type { DayOrder } from "@/components/admin/order-day";

export function DashboardStats({
  status,
  today,
  todayOrders,
  dateLabel,
  pendingReviews,
  newPqr,
  lowStock,
}: {
  status: OpenStatus;
  today: {
    ordersCount: number;
    totalSales: number;
    totalExpenses: number;
    cogsTotal: number;
    profit: number;
    missingCostCount: number;
    ordersByStatus: Record<string, number>;
    paymentsByMethod: Record<string, number>;
  };
  todayOrders: DayOrder[];
  dateLabel: string;
  pendingReviews: number;
  newPqr: number;
  lowStock: { id: string; name: string; current_stock: number; min_stock: number; unit: string }[];
}) {
  const delivered = todayOrders.filter(o => o.status === "ENTREGADO").length;
  const recentOrders = todayOrders.slice(0, 8);

  return (
    <div className="space-y-6">
      {/* Estado del negocio */}
      <Card className={status.isOpen ? "border-emerald-500/30 bg-emerald-500/5" : "border-red-500/30 bg-red-500/5"}>
        <CardContent className="flex items-center gap-3 py-3">
          <div className={`flex size-10 items-center justify-center rounded-full ${status.isOpen ? "bg-emerald-500" : "bg-red-500"}`}>
            <Clock className="size-5 text-white" />
          </div>
          <div>
            <p className="font-bold">{status.isOpen ? "ABIERTO" : "CERRADO"}</p>
            <p className="text-sm text-muted-foreground">{status.message}</p>
          </div>
        </CardContent>
      </Card>

      <DashboardQuickActions
        pendingReviews={pendingReviews}
        newPqr={newPqr}
        lowStock={lowStock.length}
      />

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <KpiCard
          icon={ShoppingCart}
          label="Pedidos hoy"
          ratio={percent(delivered, today.ordersCount) + " entregados de los vigentes"}
          advice={delivered < today.ordersCount ? "Revisa los pedidos pendientes antes de cerrar el turno." : "Compara el volumen con el mismo día de la semana pasada."}
          value={today.ordersCount}
          help={{
            what: "Pedidos creados hoy. Los cancelados no cuentan.",
          }}
        />

        <KpiCard
          icon={TrendingUp}
          tileClassName="bg-emerald-500/10"
          iconClassName="text-emerald-600"
          label="Ventas hoy (entregados)"
          value={formatCOP(today.totalSales)}
          valueClassName="text-emerald-600"
          caption={delivered ? "Ticket medio · " + formatCOP(today.totalSales / delivered) : "Sin entregas"}
          advice="Prueba ofrecer una bebida y compara el aporte por pedido."
          help={{
            what: "Suma del valor neto de los productos (subtotal menos ajustes del valor final) de los pedidos ENTREGADOS hoy. No incluye el cobro de domicilio.",
            formula: "Σ (subtotal − ajuste) · solo estado ENTREGADO",
          }}
        />

        <KpiCard
          icon={DollarSign}
          tileClassName="bg-amber-500/10"
          iconClassName="text-amber-600"
          label="Costo de lo vendido"
          ratio={percent(today.cogsTotal, today.totalSales) + " de ventas"}
          advice={today.missingCostCount ? "Completa los costos pendientes antes de interpretar el margen." : "Contrasta los gramajes de cocina con la receta más vendida."}
          value={formatCOP(today.cogsTotal)}
          valueClassName="text-amber-600"
          caption={
            today.missingCostCount > 0 ? (
              <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                <AlertTriangle className="size-3.5" />
                {today.missingCostCount} producto{today.missingCostCount > 1 ? "s" : ""} sin costo cargado
              </span>
            ) : undefined
          }
          help={{
            what: "Valor de los insumos + empaque que ya se vendieron hoy (pedidos entregados), usando el costo configurado por producto.",
            formula: "Σ (cantidad × costo del producto)",
            suggestion: "Si ves el aviso de productos sin costo, cárgalos en Productos → Costo para que este número sea exacto.",
          }}
        />

        <KpiCard
          icon={TrendingDown}
          tileClassName="bg-red-500/10"
          iconClassName="text-red-600"
          label="Gastos hoy"
          ratio={percent(today.totalExpenses, today.totalSales) + " de ventas"}
          advice="Revisa el mes completo cuando hoy se haya pagado nómina o arriendo."
          value={formatCOP(today.totalExpenses)}
          valueClassName="text-red-600"
          help={{
            what: "Suma de los gastos registrados con fecha de hoy.",
            formula: "Σ monto · fecha = hoy",
          }}
        />

        <KpiCard
          icon={Wallet}
          tileClassName={today.profit >= 0 ? "bg-blue-500/10" : "bg-red-500/10"}
          iconClassName={today.profit >= 0 ? "text-blue-600" : "text-red-600"}
          label="Utilidad hoy"
          value={formatCOP(today.profit)}
          valueClassName={today.profit >= 0 ? "text-blue-600" : "text-red-600"}
          caption={
            today.totalSales > 0
              ? `Margen: ${((today.profit / today.totalSales) * 100).toFixed(1)}%`
              : undefined
          }
          help={{
            what: "Lo que queda del día después de pagar el costo de lo vendido y los gastos.",
            formula: "Ventas entregadas − costo de lo vendido − gastos",
            suggestion: today.profit < 0
              ? "Estás en pérdida hoy: revisa el costo de lo vendido y los gastos para entender dónde se va el margen."
              : "Compara el margen semanal y confirma los gastos pendientes antes de retirar.",
          }}
        />
      </div>

      {/* Desglose */}
      <div className="grid gap-4 sm:grid-cols-2">
        {/* Por estado */}
        <Card>
          <CardHeader>
            <CardTitle>Pedidos por estado</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {Object.entries(today.ordersByStatus).length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin pedidos hoy</p>
            ) : (
              Object.entries(today.ordersByStatus).map(([status, count]) => (
                <div key={status} className="flex items-center justify-between">
                  <span className="text-sm">
                    {ORDER_STATUS_META[status as keyof typeof ORDER_STATUS_META]
                      ?.label ?? status}
                  </span>
                  <Badge variant="secondary">{count}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Por medio de pago */}
        <Card>
          <CardHeader>
            <CardTitle>Pedidos por pago</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {Object.entries(today.paymentsByMethod).length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin pedidos hoy</p>
            ) : (
              Object.entries(today.paymentsByMethod).map(([method, count]) => (
                <div key={method} className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-sm">
                    {method !== "TRANSFERENCIA" ? (
                      <Banknote className="size-4 text-emerald-600" />
                    ) : null}
                    {method !== "EFECTIVO" ? (
                      <CreditCard className="size-4 text-blue-600" />
                    ) : null}
                    {paymentLabel(method)}
                  </span>
                  <Badge variant="secondary">{count}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Low stock alert */}
      {lowStock.length > 0 ? (
        <Card className="border-amber-500/30 bg-amber-500/5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-amber-700">
              <AlertTriangle className="size-4" />
              Stock bajo ({lowStock.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {lowStock.map((item) => (
              <div key={item.id} className="flex items-center justify-between text-sm">
                <span>{item.name}</span>
                <span className="font-medium text-amber-700">
                  {item.current_stock} / {item.min_stock} {item.unit}
                </span>
              </div>
            ))}
            <Link href="/admin/inventario" className="block pt-1 text-xs font-medium text-primary hover:underline">
              Ver inventario →
            </Link>
          </CardContent>
        </Card>
      ) : null}

      {/* Pedidos recientes */}
      <Card>
        <CardHeader>
          <CardTitle>
            Pedidos recientes de hoy
            {todayOrders.length > 0 ? (
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                {todayOrders.length} en total
              </span>
            ) : null}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {recentOrders.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin pedidos hoy</p>
          ) : (
            <div className="space-y-2">
              {recentOrders.map((o) => (
                <div key={o.id} className="flex items-center justify-between border-b pb-2 last:border-0">
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-bold text-muted-foreground">#{o.order_number}</span>
                    <span className="text-sm font-medium">{o.customer_name || "—"}</span>
                    <Badge variant="outline" className="text-[10px]">
                      {o.origin}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge variant="secondary" className="text-[10px]">
                      {ORDER_STATUS_META[o.status].label}
                    </Badge>
                    <span className="text-sm font-semibold">{formatCOP(Number(o.total))}</span>
                  </div>
                </div>
              ))}
              <div className="pt-1">
                <TodayOrdersDialog
                  orders={todayOrders}
                  dateLabel={dateLabel}
                />
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
