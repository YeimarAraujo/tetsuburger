import Link from "next/link";
import { Banknote, Download, Truck, Users, Wallet } from "lucide-react";
import { CourierDirectory } from "@/components/admin/courier-directory";
import { CourierSettlementCard } from "@/components/admin/courier-settlements";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { checkStaff } from "@/features/auth/guard";
import { listCourierSettlements } from "@/features/couriers/queries";
import { settlementTotals } from "@/features/couriers/types";
import { formatCOP } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Domiciliarios · TETSU BURGER Admin" };
export const dynamic = "force-dynamic";

export default async function CouriersPage() {
  const supabase = await createClient();
  const [staff, couriers, orders, { settlements, unavailable }] = await Promise.all([
    checkStaff(),
    supabase.from("couriers").select("id, name, phone, active").order("name"),
    supabase.from("orders").select("courier_id").eq("status", "EN_CAMINO").not("courier_id", "is", null),
    listCourierSettlements(),
  ]);
  const inTransit: Record<string, number> = {};
  for (const order of orders.data ?? []) {
    inTransit[order.courier_id] = (inTransit[order.courier_id] ?? 0) + 1;
  }
  const pending = settlements.reduce((sum, row) => {
    const totals = settlementTotals(row);
    return { payable: sum.payable + totals.payable, toReturn: sum.toReturn + totals.toReturn };
  }, { payable: 0, toReturn: 0 });
  const team = couriers.data ?? [];
  const metrics = [
    { label: "Domiciliarios activos", value: String(team.filter((row) => row.active).length), detail: `${team.length} registrados`, icon: Users, color: "bg-primary/10 text-primary" },
    { label: "Pedidos en camino", value: String(Object.values(inTransit).reduce((sum, count) => sum + count, 0)), detail: `${Object.keys(inTransit).length} domiciliarios en reparto`, icon: Truck, color: "bg-sky-500/10 text-sky-700 dark:text-sky-300" },
    { label: "Por pagar", value: formatCOP(pending.payable), detail: "De cierres registrados", icon: Wallet, color: "bg-amber-500/10 text-amber-800 dark:text-amber-300" },
    { label: "Efectivo por recibir", value: formatCOP(pending.toReturn), detail: "De cierres registrados", icon: Banknote, color: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 lg:p-6">
      <PageHeader title="Domiciliarios" description="Cada domiciliario recibe el valor completo del domicilio de cada pedido.">
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline"><Link href="/admin/cierres">Ir a cierres</Link></Button>
          <Button asChild variant="outline"><Link href="/admin/export/domiciliarios"><Download className="size-4" /> Exportar CSV</Link></Button>
        </div>
      </PageHeader>
      {couriers.error || unavailable || orders.error ? (
        <p role="alert" className="rounded-lg border p-4">No se pudieron cargar los datos de reparto. Verifica que la migración 0042 esté aplicada.</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {metrics.map(({ label, value, detail, icon: Icon, color }) => (
              <div key={label} className="space-y-2 rounded-xl border bg-card p-3 shadow-sm sm:p-4">
                <span className={`inline-flex size-9 items-center justify-center rounded-lg ${color}`}><Icon className="size-4" aria-hidden /></span>
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd>
                  <span className="block break-words text-xl font-semibold tabular-nums sm:text-2xl">{value}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{detail}</span>
                </dd>
              </div>
            ))}
          </dl>
          <CourierDirectory couriers={team} inTransit={inTransit} canEdit={!!staff.isAdmin} />
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Liquidaciones</h2>
            {settlements.length === 0 && <p className="text-sm text-muted-foreground">Las liquidaciones se generan al cerrar un día con entregas asignadas.</p>}
            {settlements.map((row) => <CourierSettlementCard key={row.id} row={row} />)}
          </section>
        </>
      )}
    </div>
  );
}
