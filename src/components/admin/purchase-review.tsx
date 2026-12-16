"use client";

import { useState, useTransition } from "react";
import { classifyPurchase } from "@/features/finance/purchase-actions";
import { parseKitchenNumber } from "@/features/finance/kitchen-period";
import { categoryLabel, summarizePurchases, type Purchase } from "@/features/finance/purchases";
import { formatPaymentCOP as money } from "@/lib/format";
import { percent } from "@/lib/restaurant-metrics";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PurchaseCategory } from "./purchase-category";

function PurchaseEditor({ row }: { row: Purchase }) {
  const [category, setCategory] = useState(row.purchase_category ?? "");
  const [food, setFood] = useState(String(row.food_amount ?? ""));
  const [pack, setPack] = useState(String(row.packaging_amount ?? ""));
  const [error, setError] = useState("");
  const [saving, start] = useTransition();
  const f = parseKitchenNumber(food), p = parseKitchenNumber(pack);
  const remaining = f === null || p === null ? NaN :
    (Math.round(Number(row.total_cost) * 100) - Math.round(f * 100) - Math.round(p * 100)) / 100;
  function save() {
    setError("");
    start(async () => {
      try {
        const result = await classifyPurchase({ id: row.id, version: row.classified_at,
          category: category || null, food: f, packaging: p });
        if (result.error) setError(result.error);
      } catch {
        setError("Revisa la conexión y vuelve a intentar.");
      }
    });
  }
  return (
    <details className="border-b py-2">
      <summary className="cursor-pointer break-words">
        {row.record_date} · {row.description} · {money(row.total_cost)} · {categoryLabel(row.purchase_category)}
      </summary>
      <fieldset disabled={saving} className="mt-2 grid gap-2">
        <PurchaseCategory value={row.purchase_category} mixed onChange={setCategory} />
        {category === "mixed" && <>
          <label>Alimentos y bebidas (COP)<Input inputMode="decimal" value={food} onChange={e => setFood(e.target.value)} /></label>
          <label>Empaques (COP)<Input inputMode="decimal" value={pack} onChange={e => setPack(e.target.value)} /></label>
          <p>{remaining >= 0 ? "Otros excluidos · " + money(remaining) : "Completa ambos valores sin superar el total. Usa 0 si corresponde."}</p>
        </>}
        <Button type="button" size="sm" onClick={save}
          disabled={category === "mixed" ? !(remaining >= 0) : category === (row.purchase_category ?? "")}>
          {saving ? "Guardando…" : "Guardar clasificación"}
        </Button>
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </fieldset>
    </details>
  );
}

export function PurchaseReview({ rows, sales, possibleDuplicates }: {
  rows: Purchase[]; sales: number; possibleDuplicates: string[];
}) {
  const totals = summarizePurchases(rows);
  const [showAll, setShowAll] = useState(false);
  const [search, setSearch] = useState("");
  const visible = rows.filter(row => (!totals.count || showAll || !row.purchase_category)
    && row.description.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <div className="space-y-2 rounded-lg border p-3 text-xs">
      <p className="font-medium">Producción · {rows.length} compras del período</p>
      {[
        ["Alimentos y bebidas", totals.food],
        ["Empaques", totals.packaging],
        ["Desechables", totals.disposable],
        ["Limpieza y otros excluidos", totals.other],
        ["Sin clasificar", totals.pending],
      ].map(([label, value]) => (
        <div key={label} className="flex justify-between gap-2">
          <span>{label}</span><strong>{money(value)} · {percent(Number(value), sales)}</strong>
        </div>
      ))}
      <p className="text-muted-foreground">Porcentajes sobre ventas. Las compras de empaques no miden su consumo.</p>
      {totals.count > 0 && <p role="status" className="rounded-md bg-amber-500/10 p-2 font-medium">
        {totals.count} compras pendientes por {money(totals.pending)}. Se excluyen del cálculo automático hasta clasificarlas. Food cost y prime cost provisionales.
      </p>}
      {possibleDuplicates.length > 0 && <details>
        <summary className="cursor-pointer font-medium">Revisar coincidencias con Gastos ({possibleDuplicates.length})</summary>
        <p>Coinciden fecha y valor. Verifica los soportes antes de corregir. Solo se suman compras de Producción en este cálculo.</p>
        {possibleDuplicates.map(line => <p key={line}>{line}</p>)}
      </details>}
      {rows.length > 0 && <details>
        <summary className="cursor-pointer font-medium underline">Revisar y clasificar compras</summary>
        <p className="my-2">Las correcciones afectan esta compra en todos los períodos. Cambia la categoría de futuras compras en Inventario.</p>
        {totals.count > 0 && <label className="flex gap-2"><input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} />Mostrar también las clasificadas</label>}
        <Input className="my-2" placeholder="Buscar compra" aria-label="Buscar compra" value={search} onChange={e => setSearch(e.target.value)} />
        <div className="max-h-96 overflow-y-auto">
          {visible.map(row => <PurchaseEditor key={row.id + row.classified_at} row={row} />)}
          {!visible.length && <p>Sin coincidencias.</p>}
        </div>
      </details>}
    </div>
  );
}
