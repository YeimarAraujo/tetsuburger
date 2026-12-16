export const categories = {
  protein: "Proteínas", bakery: "Panadería", dairy: "Lácteos", produce: "Frutas y vegetales",
  sauces: "Salsas y condimentos", drink: "Bebidas", food: "Otros alimentos",
  packaging: "Empaques", disposable: "Desechables", cleaning: "Limpieza", other: "Otros no alimentarios",
  mixed: "Compra mixta",
};
export type Category = keyof typeof categories;
export const itemCategories = Object.keys(categories).filter(key => key !== "mixed") as Exclude<Category, "mixed">[];
export function categoryLabel(key: string | null) {
  return key && Object.hasOwn(categories, key) ? categories[key as Category] : "Sin clasificar";
}
export const purchaseFields = "id,record_date,description,total_cost,purchase_category,food_amount,packaging_amount,classified_at" as const;
export interface Purchase {
  id: string; record_date: string; description: string; total_cost: number | string;
  purchase_category: string | null; food_amount: number | string | null;
  packaging_amount: number | string | null; classified_at: string | null;
}
const cents = (n: number | string) => Math.round(Number(n) * 100);

export function summarizePurchases(rows: Purchase[]) {
  let food = 0, packaging = 0, other = 0, disposable = 0, pending = 0, count = 0;
  for (const row of rows) {
    const cost = cents(row.total_cost);
    switch (row.purchase_category) {
      case "protein": case "bakery": case "dairy": case "produce":
      case "sauces": case "drink": case "food": food += cost; break;
      case "packaging": packaging += cost; break;
      case "disposable": disposable += cost; break;
      case "cleaning": case "other": other += cost; break;
      case "mixed": {
        const f = cents(row.food_amount ?? NaN);
        const p = cents(row.packaging_amount ?? NaN);
        if (!(f >= 0 && p >= 0 && f + p <= cost)) {
          pending += cost;
          count++;
          break;
        }
        food += f;
        packaging += p;
        other += cost - f - p;
        break;
      }
      default: pending += cost; count++;
    }
  }
  return { food: food / 100, packaging: packaging / 100, disposable: disposable / 100,
    other: other / 100, pending: pending / 100, count };
}

export function netPurchases(base: number, adjustment: number) {
  return (cents(base) + cents(adjustment)) / 100;
}
