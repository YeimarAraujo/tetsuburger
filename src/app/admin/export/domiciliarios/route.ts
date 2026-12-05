import { checkStaff } from "@/features/auth/guard";
import { listCourierSettlements } from "@/features/couriers/queries";
import { settlementTotals } from "@/features/couriers/types";
import { bogotaDate, csvText } from "@/lib/csv";

export async function GET() {
  if (!(await checkStaff()).ok) return new Response("No autorizado", { status: 401 });
  const { settlements, unavailable } = await listCourierSettlements();
  if (unavailable) return new Response("No se pudieron consultar las liquidaciones", { status: 500 });

  const money = (amount: number) => Number(amount).toFixed(2).replace(".", ",");
  const lines = ["Cierre;Domiciliario;Pedido;Fecha de entrega;Valor del domicilio;Efectivo para el negocio;Domicilio cobrado directo;Por pagar en el cierre;Por rendir en el cierre"];
  for (const settlement of settlements) {
    const totals = settlementTotals(settlement);
    for (const [index, delivery] of settlement.courier_deliveries.entries()) {
      lines.push([
        settlement.closing_date, csvText(settlement.courier_name), csvText(delivery.order_number),
        bogotaDate(delivery.delivered_at), money(delivery.rate), money(delivery.cash), money(delivery.fee_paid),
        index === 0 ? money(totals.payable) : "", index === 0 ? money(totals.toReturn) : "",
      ].join(";"));
    }
  }
  return new Response("\ufeff" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="liquidaciones-domiciliarios.csv"',
      "Cache-Control": "private, no-store",
    },
  });
}
