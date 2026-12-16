import { classifyMenu } from "./sales-analytics";

export function percent(amount: number, base: number) {
  if (!(base > 0) || !Number.isFinite(amount / base)) return "—";
  return (amount / base).toLocaleString("es-CO", {
    style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1,
  });
}

export function operatingCosts(sales: number, opening: number, purchases: number,
  closing: number, labor: number) {
  if (sales <= 0 || [sales, opening, purchases, closing, labor].some(x => x < 0 || !Number.isFinite(x))) return null;
  const consumption = Math.round((opening + purchases - closing) * 100) / 100;
  if (consumption < 0) return null;
  return { consumption, prime: consumption + labor, remaining: sales - consumption - labor };
}

export function monthlyBreakEven(sales: number, variable: number, fixed: number, orders: number) {
  if (sales <= 0 || orders <= 0 || fixed <= 0 || variable < 0 ||
    ![sales, variable, fixed, orders].every(Number.isFinite)) return null;
  const contribution = sales - variable;
  if (contribution <= 0) return null;
  const target = fixed * sales / contribution;
  return { target, orders: Math.ceil(fixed * orders / contribution), contribution,
    safety: sales - target };
}

export function laborExpenses(rows: { category?: { name: string } | null;
  amount: string | number; includedInProductCost?: boolean }[]) {
  const categories = new Set<string>();
  let amount = 0;
  for (const row of rows) {
    const name = row.category?.name ?? "";
    const key = name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    if (!row.includedInProductCost && /\b(nominas?|sueldos?|salarios?|prestaciones sociales|seguridad social|horas extras?|mano de obra)\b/.test(key)) {
      amount += Number(row.amount);
      categories.add(name);
    }
  }
  return { amount, categories: [...categories] };
}

type Dish = { id: string; category: string | null; price: number; cost: number; sold30: number };
type Insight = { meaning: string; label: string; action: string; share: string; average: number };

export function menuInsights(items: Dish[]) {
  const groups = new Map<string, Dish[]>();
  const result = new Map<string, Insight>();
  for (const item of items) {
    if (item.sold30 <= 0 || !item.category || item.price <= 0 || item.cost <= 0) continue;
    const group = groups.get(item.category) ?? [];
    group.push(item);
    groups.set(item.category, group);
  }
  for (const group of groups.values()) {
    const units = group.reduce((sum, p) => sum + p.sold30, 0);
    if (group.length < 2 || units <= 0) continue;
    const average = group.reduce((s, p) => s + (p.price - p.cost) * p.sold30, 0) / units;
    const matrix = classifyMenu(group.map(p => ({
      key: p.id, name: p.id, units: p.sold30, revenue: p.price * p.sold30, cost: p.cost * p.sold30,
    })));
    for (const item of matrix) {
      const [label, meaning, action] = item.marginPerUnit <= 0
        ? ["Sin aporte positivo", item.marginPerUnit < 0 ? "Pierdes dinero en cada unidad porque cuesta más de lo que cobras." : "El precio apenas cubre el costo del producto. No queda dinero para los gastos fijos.", "Verifica los costos de la receta y ajusta el precio antes de ofrecer descuentos."]
        : item.menuClass === "estrella"
          ? ["Estrella", "Se vende bien y deja por unidad tanto o más que el promedio de su categoría.", "Destácalo en el menú y asegúrate de tener ingredientes en las horas de mayor demanda."]
        : item.menuClass === "caballo"
          ? ["Caballo de batalla", "Se vende bien, pero deja menos por unidad que el promedio de su categoría.", "Controla el tamaño de las porciones y ofrece un adicional que deje buen margen."]
        : item.menuClass === "rompecabezas"
          ? ["Enigma", "Se vende poco, pero deja por unidad tanto o más que el promedio de su categoría.", "Dale más visibilidad en el menú y prueba una foto nueva antes de bajar el precio."]
          : ["Baja rotación y aporte", "Se vende poco y deja menos por unidad que el promedio de su categoría.", "Revisa si estuvo disponible. Si sigue vendiendo poco, simplifica la receta o prueba reemplazarlo."];
      result.set(item.key, { label, meaning, action, share: percent(item.units, units), average });
    }
  }
  return result;
}
