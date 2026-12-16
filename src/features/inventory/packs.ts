import { z } from "zod";
export const packSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(30),
  supplier: z.string().trim().max(60),
  factor: z
    .number()
    .positive()
    .max(1000000)
    .refine((n) => Math.abs(n * 1000 - Math.round(n * 1000)) < 1e-6),
});
export const profileSchema = z
  .object({
    inventory_item_id: z.uuid(),
    revision: z.uuid().nullable(),
    coverage_days: z.number().int().min(1).max(60),
    packs: z.array(packSchema).max(30),
  })
  .refine(
    (p) =>
      new Set(p.packs.map((pack) => pack.id)).size === p.packs.length &&
      new Set(
        p.packs.map((pack) =>
          [
            pack.name.toLowerCase(),
            pack.supplier.toLowerCase(),
            pack.factor,
          ].join("/"),
        ),
      ).size === p.packs.length,
  );
export type Pack = z.infer<typeof packSchema>;
export type PackProfile = z.infer<typeof profileSchema>;
export type Receipt = {
  pack: Pack | null;
  factor: number;
  stockUnit: string;
  entered: number;
  price: number;
  previousPrice: number | null;
  previousCost: number;
  cost: number;
};
export function packLabel(p: Pack, unit: string) {
  return (
    p.name +
    " × " +
    p.factor.toLocaleString("es-CO") +
    " " +
    unit +
    (p.supplier ? " · " + p.supplier : "")
  );
}
export function packedCount(
  entries: Record<string, string>,
  loose: string,
  packs: Pack[],
) {
  if (!loose && !Object.values(entries).some(Boolean)) return null;
  if (loose && !/^\d{1,9}([.,]\d{1,3})?$/.test(loose)) return null;
  let total = Math.round(Number(loose.replace(",", ".")) * 1000);
  for (const pack of packs) {
    const n = entries[pack.id] || "0";
    if (!/^\d{1,9}$/.test(n)) return null;
    total += Number(n) * Math.round(pack.factor * 1000);
  }
  return total > 999999999999 ? null : total / 1000;
}
export function reorder(
  used: number,
  stock: number,
  min: number,
  days: number,
  pack?: Pack,
) {
  const daily = used / 28;
  const target =
    Math.max(
      Math.round(min * 1000),
      Math.ceil((Math.round(used * 1000) * days) / 28),
    ) / 1000;
  const missing = Math.max(0, Math.round((target - stock) * 1000)) / 1000;
  return {
    daily,
    target,
    missing,
    packages: pack
      ? Math.ceil(Math.round(missing * 1000) / Math.round(pack.factor * 1000))
      : null,
  };
}
export function weighted(
  stock: number,
  cost: number,
  qty: number,
  price: number,
  factor: number,
) {
  if (qty <= 0 || factor <= 0 || price <= 0) return null;
  const value =
    stock > 0 && cost > 0
      ? (stock * cost + price * qty) / (stock + qty * factor)
      : price / factor;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
