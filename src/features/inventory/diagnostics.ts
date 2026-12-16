import { foodVariance } from "./control";
import type { KitchenHistory } from "../finance/kitchen-period";
const round = (n: number) => Math.round(n * 100) / 100;
export function kitchenCheck(
  food: number | undefined,
  c: KitchenHistory["comparison"],
  pending: number,
  partial: boolean,
) {
  const valid =
    !!c &&
    [c.staff, c.courtesy, c.loss].every((n) => Number.isFinite(n) && n >= 0);
  const waste = valid ? round(c.loss - c.staff - c.courtesy) : null;
  const conflict =
    valid && (waste! < 0 || (food != null && round(food - c.loss) < 0));
  const commercial =
    valid && !conflict && !pending && food != null
      ? round(food - c.loss)
      : null;
  const gap = foodVariance(commercial, c?.theory, c?.missing ?? 0, pending);
  const result = (label: string, action: string, ok = false) => ({
    label,
    action,
    ok,
    waste,
    commercial,
    gap,
  });
  if (pending)
    return result(
      "Compras pendientes",
      "Clasifica " + pending + " compras para separar alimentos y empaques.",
    );
  if (!valid)
    return result(
      "Sin conciliación",
      "Vuelve a cargar para consultar las salidas de cocina.",
    );
  if (conflict)
    return result(
      "Revisar salidas",
      "Las salidas superan el consumo disponible. Verifica fechas, cantidades y registros duplicados.",
    );
  if (food == null)
    return result(
      "Consumo pendiente",
      "Revisa inventario inicial, compras netas y cierre del período.",
    );
  if (c.missing)
    return result(
      "Faltan recetas",
      "Revisa " + c.missing + " pedidos entregados sin consumo registrado.",
    );
  if (gap == null)
    return result(
      "Sin referencia",
      "Comprueba las ventas entregadas y los costos de las recetas.",
    );
  if (partial || c.estimate)
    return result(
      "Diferencia estimada",
      "Verifica las cantidades con un conteo completo y revisa costos históricos.",
    );
  if (gap > 0)
    return result(
      "Consumo por encima de receta",
      "Revisa porciones, mermas sin registrar y cambios de costo.",
    );
  if (gap < 0)
    return result(
      "Consumo por debajo de receta",
      "Revisa unidades, compras faltantes y cantidades del cierre.",
    );
  return result(
    "Consumo conciliado",
    waste
      ? "Revisa en Salidas qué motivos de merma se repiten."
      : "Las salidas registradas explican la diferencia con las recetas.",
    true,
  );
}
export function stockCheck(
  missing: number,
  full: boolean,
  due: boolean,
  low: number,
) {
  if (missing)
    return [
      "Faltan datos",
      missing + " insumos sin costo o categoría. Completa sus fichas.",
      "Existencias",
    ];
  if (!full)
    return [
      "Sin conteo inicial",
      "Haz el primer conteo completo antes de planear compras.",
      "Conteo físico",
    ];
  if (due)
    return [
      "Cierre semanal",
      "Verifica todas las existencias en el próximo cierre.",
      "Conteo físico",
    ];
  if (low)
    return [
      "Reponer",
      low +
        " insumos en el mínimo o por debajo. Verifica cantidades antes de comprar.",
      "Existencias",
    ];
  return [
    "Stock sobre mínimos",
    "Revisa los insumos críticos al cerrar el turno.",
    "Conteo físico",
  ];
}
