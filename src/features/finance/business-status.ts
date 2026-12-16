import { formatCOP as money } from "../../lib/format";
import { percent } from "../../lib/restaurant-metrics";
import type { recordedEquilibrium } from "./recorded-equilibrium";

export type BusinessStatus = {
  tone: "positive" | "attention" | "loss" | "neutral";
  label: string;
  title: string;
  detail: string;
  action: string;
  progress?: number;
};

export function equilibriumStatus(
  data: ReturnType<typeof recordedEquilibrium>, sales: number, orders: number, current: boolean,
): BusinessStatus {
  const { result, reason, profit } = data;
  if (!result) {
    const blocked = data.nonPositiveContribution;
    return {
      tone: blocked ? "loss" : "attention",
      label: blocked ? "Sin aporte" : "Datos pendientes",
      title: blocked ? "Sin aporte para cubrir gastos fijos" : "Equilibrio pendiente de confirmar",
      detail: reason ?? "Revisa los datos del período.",
      action: blocked ? "Revisa el costo por porción y las comisiones antes de buscar más pedidos." :
        "Resultado registrado hasta el corte · " + money(profit) + ". Revisa las ventas, costos y gastos del mes.",
    };
  }
  const delta = Math.round(profit * 100);
  const remaining = Math.max(0, result.orders - orders);
  const progress = sales / result.target * 100;
  const detail = money(sales) + " vendidos de " + money(Math.ceil(result.target)) + " necesarios.";
  if (delta < 0) return {
    tone: current ? "attention" : "loss", progress,
    label: current ? "Por debajo del equilibrio" : "Meta no alcanzada",
    title: (current ? "Faltan " : "Faltaron ") + money(Math.ceil(-result.safety)) + " en ventas para cubrir gastos",
    detail,
    action: current ? "Con el aporte promedio actual, necesitas " + remaining +
      (remaining === 1 ? " pedido adicional." : " pedidos adicionales.") :
      "La pérdida operativa fue de " + money(-profit) + ". Revisa el aporte por pedido y los gastos fijos.",
  };
  return {
    tone: delta > 0 ? "positive" : "neutral", progress,
    label: delta > 0 ? "Equilibrio superado" : "En equilibrio",
    title: delta > 0 ? "Superaste el equilibrio por " + money(result.safety) + " en ventas" : "Alcanzaste el punto de equilibrio",
    detail,
    action: "Utilidad operativa registrada · " + money(profit) + ". " +
      (current ? "Comprueba si quedan facturas del mes por registrar." : "Contrasta este resultado con el flujo de caja."),
  };
}

export function businessStatus(sales:number, profit:number, change:number, incomplete:boolean): BusinessStatus {
  const cash = change === 0 ? "La caja se mantuvo estable." :
    "La caja " + (change > 0 ? "aumentó " : "disminuyó ") + money(Math.abs(change)) + ".";
  if (incomplete) return {tone:"attention", label:"Provisional", title:"Resultado provisional",
    detail:"Hay ventas sin costo histórico completo. " + cash,
    action:"Verifica los costos de los pedidos antes de interpretar la utilidad."};
  if (sales <= 0) return {tone:"attention", label:"Sin ventas netas", title:"Sin ventas netas positivas",
    detail:"Resultado registrado · " + money(profit) + ". " + cash,
    action:"Comprueba las entregas y los ajustes del período."};
  const detail = "Margen operativo de " + percent(profit,sales) + ". " + cash;
  if (profit < 0) return {tone:"loss",label:"En pérdida",title:"Pérdida operativa de " + money(-profit), detail,
    action:"Revisa el costo vendido y los gastos de mayor importe."};
  if (profit === 0) return {tone:"neutral",label:"Sin ganancia",title:"Ventas y costos a la par",detail,
    action:"Los ingresos cubrieron exactamente el costo vendido y los gastos registrados."};
  return {tone:change<0?"attention":"positive",label:change<0?"Con utilidad · Caja en descenso":"Con utilidad",title:"Utilidad operativa de " + money(profit),detail,
    action: change<0 ? "La utilidad no se reflejó en caja. Revisa compras pagadas, retiros y cobros en la conciliación." :
      "Antes de retirar dinero, revisa obligaciones y reservas en el panel de liquidez."};
}
