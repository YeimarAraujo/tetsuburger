import { bogotaToday } from "@/lib/bogota";
import { formatCOP } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export async function ExternalDeliveriesSummary() {
  const day = bogotaToday();
  const start = new Date(`${day}T00:00:00-05:00`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const db = await createClient();
  const { data, error } = await db.from("orders")
    .select("id,order_number,delivery_fee,delivery_external_provider,delivery_external_cost")
    .eq("courier_external", true).eq("status", "ENTREGADO")
    .gte("delivered_at", start.toISOString()).lt("delivered_at", end.toISOString())
    .order("delivered_at", { ascending: false });
  if (error) {
    console.error("No se pudo consultar el reparto externo", { code: error.code });
    return <p role="alert" className="text-sm text-muted-foreground">El resumen de servicios externos no está disponible.</p>;
  }
  if (!data.length) return null;

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Servicios externos entregados hoy</h2>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/60 text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2">Pedido y proveedor</th>
              <th scope="col" className="px-3 py-2 text-right">Cobro</th>
              <th scope="col" className="px-3 py-2 text-right">Costo</th>
              <th scope="col" className="px-3 py-2 text-right">Diferencia</th>
            </tr>
          </thead>
          <tbody>
            {data.map((row) => {
              const cost = row.delivery_external_cost;
              const difference = cost == null ? null : Number(row.delivery_fee) - Number(cost);
              return (
                <tr className="border-t" key={row.id}>
                  <td className="px-3 py-2">#{row.order_number} · {row.delivery_external_provider ?? "Proveedor pendiente"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatCOP(Number(row.delivery_fee))}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{cost == null ? "Por registrar" : formatCOP(Number(cost))}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{difference == null ? "—" : formatCOP(difference)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
