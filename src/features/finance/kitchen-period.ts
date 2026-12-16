import { z } from "zod";

export const kitchenPrefix = "kitchen-period:";
export const periodKey = (from: string, to: string) => kitchenPrefix + to + ":" + from;

const amount = z.number().min(0).max(999_999_999_999.99).refine(
  n => Number(n.toFixed(2)) === n, "Usa hasta dos decimales.",
);

export const kitchenPeriodSchema = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
  opening: amount.nullable(),
  purchases: amount.nullable(),
  automatic: z.boolean().optional(),
  adjustment: z.number().min(-9999999999).max(9999999999).refine(n => Number(n.toFixed(2)) === n).optional(),
  closing: amount.nullable(),
  labor: amount.nullable(),
  hours: amount.nullable(),
}).superRefine((data, ctx) => {
  const { opening, purchases, closing, labor, hours } = data;
  if (data.from > data.to) ctx.addIssue({ code: "custom", message: "Revisa las fechas." });
  if ([opening, purchases, closing, labor, hours].every(n => n === null))
    ctx.addIssue({ code: "custom", message: "Ingresa al menos un valor para guardar." });
  if (opening !== null && purchases !== null && closing !== null &&
      Math.round(closing * 100) > Math.round(opening * 100) + Math.round(purchases * 100))
    ctx.addIssue({ code: "custom", message: "El inventario final supera al inicial más las compras." });
});

export type KitchenPeriod = z.infer<typeof kitchenPeriodSchema>;
export type KitchenHistory = {
  partial?:boolean;
  automaticOpening?:boolean;
  unvalued?:boolean;
  countedOpening?:number|null;
  countedClosing?:number|null;
  comparison?:{missing:number;theory:number|null;loss:number;staff:number;courtesy:number;estimate:boolean}|null;
  current: KitchenPeriod | null;
  version: string | null;
  previousClosing: number | null;
  recent: { from: string; to: string; draft: boolean }[];
  historyError?: boolean;
  unavailable: boolean;
};

export function recentKitchenPeriods(rows: { key: string; value: unknown }[]) {
  return rows.slice(0, 12).flatMap(row => {
    const parsed = kitchenPeriodSchema.safeParse(row.value);
    if (!parsed.success) return [];
    const { from, to, opening, closing, purchases, labor } = parsed.data;
    if (row.key !== periodKey(from, to)) return [];
    return [{ from, to, draft: [opening, closing, purchases, labor].includes(null) }];
  });
}

export function parseKitchenNumber(value: string) {
  if (!value.trim()) return null;
  return /^\d{1,12}([.,]\d{1,2})?$/.test(value.trim()) ? Number(value.replace(",", ".")) : NaN;
}

export function initialKitchenValues(history: KitchenHistory, detectedLabor: number | null) {
  const saved = history.current;
  return [
    history.countedOpening ?? (saved ? saved.opening : history.previousClosing), saved?.purchases,
    history.countedClosing ?? saved?.closing, saved ? saved.labor : detectedLabor, saved?.hours,
  ].map(value => value == null ? "" : String(value));
}
