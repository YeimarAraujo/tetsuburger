import { z } from "zod";
export const mealTemplate = z.object({
  title: z.string().trim().min(1).max(80),
  portions: z.coerce.number().int().min(1).max(50),
  ingredients: z
    .array(
      z.object({
        id: z.uuid(),
        quantity: z
          .number()
          .positive()
          .max(999999999.999)
          .refine((n) => Math.round(n * 1000) / 1000 === n),
      }),
    )
    .min(1)
    .max(50)
    .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length),
});
export const templateRecord = mealTemplate.extend({
  id: z.uuid(),
  revision: z.uuid(),
});
export type MealTemplate = z.infer<typeof templateRecord>;
export function ingredientAmounts(ids: string[], data: FormData) {
  return ids.map((id) => ({ id, quantity: Number(data.get("qty-" + id)) }));
}
