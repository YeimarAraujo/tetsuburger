import { formatCOP } from "../../lib/format";
import { percent } from "../../lib/restaurant-metrics";
import type { OperatingResult } from "./liquidity";

type Snapshot = OperatingResult & {
  missingCostCount: number;
  incompleteSnapshot?: boolean;
  cancelled: number;
  deliveredOrdersCount: number;
  prodCost: number;
};

export function managementInsights(stats: Snapshot, change: number, unclassified: number, duplicates: number) {
  const { sales, netProfit, cogs, expenses, prodCost, missingCostCount, deliveredOrdersCount, cancelled } = stats;
  const cards: { title: string; value: string; action: string; alert: boolean }[] = [];
  if (missingCostCount || stats.incompleteSnapshot) {
    cards.push({ title: "Margen provisional", value: missingCostCount ? missingCostCount + " sin costo" : "Costos históricos incompletos",
      action: "Completa los costos de los productos vendidos antes de ajustar precios.", alert: true });
  } else if (sales <= 0) {
    cards.push({ title: "Sin ventas netas positivas", value: formatCOP(sales),
      action: "Comprueba las entregas y los ajustes del período antes de evaluar el margen.", alert: true });
  } else {
    cards.push({ title: "Margen operativo", value: percent(netProfit, sales),
      action: netProfit < 0 ? (cogs >= sales ? "El costo vendido absorbe las ventas. Revisa recetas y precios." :
        "La utilidad bruta no cubre los gastos. Revisa las categorías de mayor importe.")
        : netProfit === 0 ? "El resultado está en cero. Revisa el aporte por producto." :
        "De cada $100 vendidos, " + formatCOP(100 * (cogs + expenses) / sales) + " cubren costos y gastos. Contrasta el margen con tu meta.",
      alert: netProfit <= 0 });
  }
  cards.push({ title: "Flujo neto", value: formatCOP(change),
    action: change < 0 ? (netProfit > 0 && !missingCostCount && !stats.incompleteSnapshot ?
      "Hay utilidad registrada y la caja bajó. Compara compras pagadas y retiros en la conciliación." :
      "Salió más dinero del que entró. Revisa pagos y retiros en el flujo de efectivo.") :
      "Contrasta el saldo final con la caja contada y el banco. El flujo no indica cuánto retirar.",
    alert: change < 0 });
  if (unclassified || duplicates) {
    cards.push({ title: "Compras por revisar", value: unclassified ? unclassified + " sin clasificar" : duplicates + " coincidencias",
      action: unclassified ? "Clasifica las compras para separar alimentos y empaques." :
      "Comprueba los importes que coinciden con Gastos antes de corregir registros.", alert: true });
  } else if (!missingCostCount && !stats.incompleteSnapshot && prodCost > cogs) {
    cards.push({ title: "Compras sobre costo vendido", value: formatCOP(prodCost - cogs),
      action: "Contrasta las compras con los inventarios y las mermas. La diferencia puede quedar en existencias.", alert: false });
  } else if (cancelled) {
    cards.push({ title: "Pedidos cancelados", value: String(cancelled),
      action: "Revisa si las cancelaciones se concentran en algún horario o canal.", alert: true });
  } else if (deliveredOrdersCount && sales > 0) {
    cards.push({ title: "Ticket por entrega", value: formatCOP(sales / deliveredOrdersCount),
      action: "Prueba un adicional con buen aporte y compara el ticket en el próximo período.", alert: false });
  }
  return cards;
}
