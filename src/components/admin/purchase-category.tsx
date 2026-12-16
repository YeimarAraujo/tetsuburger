import { categories, itemCategories } from "@/features/finance/purchases";

export function PurchaseCategory({ value, mixed = false, onChange }: {
  value?: string | null; mixed?: boolean; onChange?: (value: string) => void;
}) {
  return (
    <label className="grid gap-1 text-sm font-medium">
      Categoría de compra
      <select name="purchase_category" defaultValue={value ?? ""} onChange={e => onChange?.(e.target.value)}
        className="h-10 w-full rounded-md border bg-background px-2 text-sm">
        <option value="">Sin clasificar</option>
        {itemCategories.map(key => <option key={key} value={key}>{categories[key]}</option>)}
        {mixed && <option value="mixed">{categories.mixed}</option>}
      </select>
    </label>
  );
}
