"use client";

import { PurchaseCategory } from "./purchase-category";
import { categoryLabel } from "@/features/finance/purchases";

import { percent } from "@/lib/restaurant-metrics";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, Loader2, PackagePlus, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { createProductionRecord, createItemFromPurchase } from "@/features/production/actions";
import { findInventoryItemByBarcode } from "@/features/inventory/actions";
import { formatCOP, formatDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { KpiCard } from "@/components/admin/kpi-card";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { BarcodeCameraButton } from "@/components/admin/barcode-camera";
import { TablePagination, usePagination } from "@/components/admin/table-pagination";
import { conversion } from "@/features/inventory/control";
import { UNITS } from "@/lib/units";

import {packLabel,weighted,type PackProfile,type Receipt} from "@/features/inventory/packs";
interface InventoryItem {
  profile?:PackProfile;cost?:number;current_stock?:number;
  id: string;
  purchase_category: string | null;
  name: string;
  unit: string;
  barcode: string | null;
}

interface ProdRow {
  freight:number;
  purchase_snapshot?:Receipt|null;
  id: string;
  record_date: string;
  description: string;
  purchase_category: string | null;
  quantity: number;
  unit: string;
  unit_cost: number;
  total_cost: number;
  notes: string;
  item?: { name: string } | null;
}

function bogotaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

function PurchaseSnapshot({receipt:r}:{receipt?:Receipt|null}){
if(!r)return null;
const reference=r.previousPrice??r.previousCost;
return <div className="mt-1 grid gap-1 text-xs font-normal">
<span>{r.pack?packLabel(r.pack,r.stockUnit):"Entrada"} · +{r.entered} {r.stockUnit}</span>
<span>Costo de inventario · $ {r.cost.toLocaleString("es-CO")}/{r.stockUnit}</span>
{reference>0&&r.price>reference&&<span className="w-fit rounded-full bg-orange-100 px-2 py-1 font-medium text-orange-900">Precio +{((r.price/reference-1)*100).toLocaleString("es-CO",{maximumFractionDigits:1})}% vs. {r.previousPrice?"última compra":"costo anterior"}</span>}
</div>
}
function DayPurchasesTable({ records }: { records: ProdRow[] }) {
  const pager = usePagination(records);
  return (
    <Card>
      <CardContent className="overflow-x-auto py-2">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th className="pb-2 pr-3 font-medium">Insumo</th>
              <th className="pb-2 pr-3 font-medium">Descripción</th>
              <th className="pb-2 pr-3 text-right font-medium">Cant.</th>
              <th className="pb-2 pr-3 text-right font-medium">Costo/ud</th>
              <th className="pb-2 pr-3 text-right font-medium">Total</th>
              <th className="hidden pb-2 font-medium md:table-cell">Notas</th>
            </tr>
          </thead>
          <tbody>
            {pager.visible.map((r) => (
              <tr key={r.id} className="border-b last:border-0">
                <td className="py-2 pr-3">
                  {r.item?.name ? (
                    <Badge variant="outline" className="gap-1 text-xs">
                      <PackagePlus className="size-3" />
                      {r.item.name}
                    </Badge>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className="py-2 pr-3 font-medium">{r.description}<p className="text-xs text-muted-foreground">{categoryLabel(r.purchase_category)}</p><PurchaseSnapshot receipt={r.purchase_snapshot}/></td>
                <td className="py-2 pr-3 text-right">{r.quantity} {r.unit}</td>
                <td className="py-2 pr-3 text-right text-muted-foreground">
                  {Number(r.unit_cost) > 0 ? formatCOP(Number(r.unit_cost)) : "—"}
                </td>
                <td className="py-2 pr-3 text-right font-semibold">
                  {formatCOP(Number(r.total_cost)+r.freight)}
                  {r.freight>0&&<p className="whitespace-nowrap text-xs font-normal text-muted-foreground">Incluye domicilio · {formatCOP(r.freight)}</p>}
                </td>
                <td className="hidden max-w-[180px] truncate py-2 text-muted-foreground md:table-cell">
                  {r.notes || "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <TablePagination pager={pager} />
      </CardContent>
    </Card>
  );
}

export function ProductionManager({
  records,
  inventoryItems,
}: {
  records: ProdRow[];
  inventoryItems: InventoryItem[];
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [newItemDialog, setNewItemDialog] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedItem, setSelectedItem] = useState<string>("");
  const [quantity, setQuantity] = useState<string>("1");
  const [presentation,setPresentation]=useState("");
  const [pack,setPack]=useState("");
  const [added,setItems]=useState<InventoryItem[]>([]);
  const items=[...inventoryItems,...added.filter(a=>!inventoryItems.some(i=>i.id===a.id))];
  const item=items.find(i=>i.id===selectedItem);
  const stockUnit=item?.unit;
  const savedPack=item?.profile?.packs.find(p=>p.id===presentation);
  const purchaseUnit=savedPack?.name||presentation||stockUnit||"unidad";
  const automatic=savedPack?.factor??(stockUnit?conversion(purchaseUnit,stockUnit):1);
  const factor=automatic??Number(pack);
  const [unitCost, setUnitCost] = useState<string>("");
  const preview=weighted(item?.current_stock??0,item?.cost??0,Number(quantity),Number(unitCost),factor);
  function chooseItem(id:string){
    setSelectedItem(id);
    setPresentation(items.find(i=>i.id===id)?.profile?.packs[0]?.id??"");
    setPack("");setQuantity("1");setUnitCost("");
  }
  const [barcodeInput, setBarcodeInput] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanMsg, setScanMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [newItemBarcode, setNewItemBarcode] = useState("");

  const [freight,setFreight]=useState<string|null>(null);
  const shipping=Number(freight)||0;
  const totalCost = (Number(quantity) || 0) * (Number(unitCost) || 0);

  async function doScan(codeOverride?: string) {
    const code = (codeOverride ?? barcodeInput).trim();
    if (!code) return;
    setScanning(true);
    setScanMsg(null);
    const item = await findInventoryItemByBarcode(code);
    setScanning(false);
    if (item) {
      chooseItem(item.id);
      setScanMsg({ ok: true, text: `Encontrado: ${item.name}. Solo completa cantidad, costo y describe.` });
    } else {
      setNewItemBarcode(code);
      setNewItemDialog(true);
      setScanMsg({ ok: false, text: "Ese código no estaba en inventario: crea el insumo para guardarlo." });
    }
  }

  async function handleRecordSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const fd = new FormData(e.currentTarget);
    const payload = {
      record_date: String(fd.get("record_date") ?? bogotaToday()),
      inventory_item_id: selectedItem || null,
      purchase_category: String(fd.get("purchase_category") ?? "") || null,
      description: String(fd.get("description") ?? ""),
      quantity: String(fd.get("quantity") ?? "1"),
      unit: purchaseUnit, stock_unit: stockUnit, factor,
      pack_id:savedPack?.id,revision:savedPack?item?.profile?.revision:undefined,
      unit_cost: String(fd.get("unit_cost") ?? "0"),
      notes: String(fd.get("notes") ?? ""),
      freight:shipping,
      from_caja: String(fd.get("from_caja") === "on"),
      metodo: String(fd.get("metodo") ?? "EFECTIVO"),
      bolsillo: String(fd.get("bolsillo") ?? "COMPRAS"),
    };

    const result = await createProductionRecord(payload);
    setSaving(false);
    if (result.error) { setError(result.error); return; }

    toast.success(selectedItem ? "Compra registrada e inventario actualizado" : "Compra registrada");
    setDialogOpen(false);
    setFreight(null);
    chooseItem("");
    setQuantity("1");
    setUnitCost("");
    startTransition(() => router.refresh());
  }

  async function handleNewItemSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const fd = new FormData(e.currentTarget);
    const payload = {
      purchase_category: String(fd.get("purchase_category") ?? "") || null,
      name: String(fd.get("name") ?? ""),
      unit: String(fd.get("unit") ?? "unidad"),
      barcode: String(fd.get("barcode") ?? ""),
    };

    const result = await createItemFromPurchase(payload);
    setSaving(false);
    if (result.error) { setError(result.error); return; }

    if (result.id) {
      setItems((prev) => [...prev, { id: result.id!, name: payload.name, purchase_category: payload.purchase_category, unit: payload.unit, barcode: payload.barcode || null }]);
      chooseItem(result.id);
    }

    toast.success("Insumo creado");
    setNewItemDialog(false);
    setBarcodeInput("");
    setScanMsg(null);
  }

  // Agrupar por día
  const grouped = records.reduce((acc, r) => {
    const day = r.record_date;
    if (!acc[day]) acc[day] = [];
    acc[day].push(r);
    return acc;
  }, {} as Record<string, ProdRow[]>);

  return (
    <>
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {records.length} compras · el inventario se actualiza automáticamente
        </p>
        <Button onClick={() => setDialogOpen(true)}>
          <Plus className="size-4" />
          Registrar compra
        </Button>
      </div>

      {/* Resumen del día de hoy */}
      {records.filter((r) => r.record_date === bogotaToday()).length > 0 ? (
        <KpiCard
          icon={PackagePlus}
          tileClassName="bg-primary/10"
          iconClassName="text-primary"
          label="Compras de hoy"
          ratio={percent(records.filter(r => r.record_date === bogotaToday()).length, records.length) + " de los registros mostrados"}
          advice="Verifica el costo por unidad útil después de limpieza y merma antes de comparar proveedores."
          value={formatCOP(
            records
              .filter((r) => r.record_date === bogotaToday())
              .reduce((s, r) => s + Number(r.total_cost)+r.freight, 0)
          )}
          caption={`${records.filter((r) => r.record_date === bogotaToday()).length} registros`}
          help={{
            what: "Valor de los insumos y domicilios de las compras mostradas. El envío se registra como gasto.",
            formula: "Insumos + domicilios de compra del día",
          }}
        />
      ) : null}

      {/* Lista por día */}
      {Object.entries(grouped).sort((a, b) => b[0].localeCompare(a[0])).map(([date, dayRecords]) => {
        const dayTotal = dayRecords.reduce((s, r) => s + Number(r.total_cost)+r.freight, 0);
        return (
          <div key={date} className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-bold">{formatDate(`${date}T12:00:00Z`)}</h3>
              <div className="text-right"><Badge variant="secondary">{formatCOP(dayTotal)}</Badge>
              {dayRecords.some(r=>r.freight>0)&&<p className="text-xs text-muted-foreground">Domicilios · {formatCOP(dayRecords.reduce((n,r)=>n+r.freight,0))}</p>}</div>
            </div>
            <DayPurchasesTable records={dayRecords} />
          </div>
        );
      })}

      {records.length === 0 && (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">
            No hay compras registradas. Registra la materia prima que compraste hoy.
          </CardContent>
        </Card>
      )}

      {/* Diálogo: registrar compra */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="w-[calc(100%-2rem)] sm:max-w-2xl" bodyClassName="sm:p-6">
          <DialogHeader>
            <DialogTitle>Registrar compra del día</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleRecordSubmit} className="space-y-4 [overflow-wrap:anywhere] [&_input]:h-10 [&_label]:leading-snug [&_[data-slot=select-trigger]]:h-10">
            <div className="space-y-2">
              <Label>Código de barras del empaque</Label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] [&>button]:h-10">
                <Input
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); doScan(); } }}
                  placeholder="Escanea o pega el código"
                  className="col-span-2 sm:col-span-1"
                  autoFocus
                />
                <Button type="button" variant="outline" onClick={() => doScan()} disabled={scanning}>
                  {scanning ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
                  Buscar
                </Button>
                <BarcodeCameraButton onDetected={(code) => doScan(code)} />
              </div>
              {scanMsg ? (
                <p className={`text-xs ${scanMsg.ok ? "text-emerald-600" : "text-amber-600"}`}>
                  {scanMsg.text}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Si el insumo ya existe en inventario se preselecciona abajo; si no, se crea con ese código.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <div className="space-y-2">
                <Label>Fecha</Label>
                <Input name="record_date" type="date" defaultValue={bogotaToday()} />
              </div>
              <div className="space-y-2">
                <Label>Insumo del inventario</Label>
                <div className="flex gap-2">
                  <Select value={selectedItem} onValueChange={chooseItem}>
                    <SelectTrigger className="flex-1" title={item?.name}>
                      <SelectValue placeholder="Seleccionar (opcional)" />
                    </SelectTrigger>
                    <SelectContent position="popper" align="start" className="w-(--radix-select-trigger-width)">
                      {items.map((i) => (
                        <SelectItem key={i.id} value={i.id}>
                          {i.name} ({i.unit})
                          {i.barcode ? ` · ${i.barcode}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button type="button" variant="outline" size="icon" className="size-10 shrink-0" aria-label="Crear insumo" onClick={() => { setNewItemBarcode(""); setNewItemDialog(true); }}>
                    <Plus className="size-4" />
                  </Button>
                </div>
                {selectedItem && (
                  <p className="flex items-center gap-1.5 text-xs text-emerald-600">
                    <CircleCheck className="size-3.5" />
                    El stock se actualizará automáticamente
                  </p>
                )}
              </div>
            </div>

            {selectedItem ? <p className="text-sm">Categoría del insumo · {categoryLabel(items.find(i => i.id === selectedItem)?.purchase_category ?? null)}</p> : <PurchaseCategory />}
            <p className="text-xs text-muted-foreground">Para una factura mixta registra los conceptos por separado o distribuye el importe desde Finanzas.</p>
            <div className="space-y-2">
              <Label>Descripción de la compra *</Label>
              <Input key={selectedItem} defaultValue={item?.name??""} name="description" required placeholder="Ej: Carne molida premium" />
            </div>

            <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1.5fr)]">
              <div className="grid min-w-0 gap-2">
                <Label>Cantidad *</Label>
                <Input name="quantity" type="number" min={savedPack?1:0.001} step={savedPack?1:0.001} required value={quantity} onChange={(e) => setQuantity(e.target.value)} />
              </div>
              <div className="grid min-w-0 gap-2">
                <Label>Presentación</Label>
                <Select name="unit" value={presentation||stockUnit||"unidad"} onValueChange={v=>{setPresentation(v);setPack("");setUnitCost("");setQuantity("1")}}>
                  <SelectTrigger title={savedPack && item ? packLabel(savedPack,item.unit) : purchaseUnit}>
                    <SelectValue placeholder="Selecciona unidad" />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start" className="w-(--radix-select-trigger-width)">
                    {item?.profile?.packs.map(p=><SelectItem key={p.id} value={p.id}>{packLabel(p,item.unit)}</SelectItem>)}
                    {UNITS.map((u) => (
                      <SelectItem key={u} value={u}>
                        {u}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid min-w-0 gap-2">
                <Label>Precio por {purchaseUnit} (COP)</Label>
                <Input name="unit_cost" type="number" required={!!savedPack} min={savedPack?0.01:0} step="0.01" value={unitCost} inputMode="decimal" placeholder="3250" onChange={(e) => setUnitCost(e.target.value)} />
              </div>
            </div>

            {stockUnit && <div className="space-y-2 rounded-xl bg-muted p-3 text-sm">
              {savedPack&&<strong>{packLabel(savedPack,stockUnit)}</strong>}
              {automatic===null&&<label>¿Cuántas unidades de inventario ({stockUnit}) contiene 1 {purchaseUnit}?
                <Input required type="number" min="0.001" step="0.001" value={pack} onChange={e=>setPack(e.target.value)}/></label>}
              {factor>0&&<p>Entran {(Number(quantity)*factor).toLocaleString("es-CO")} {stockUnit} · Costo por {stockUnit} $ {(Number(unitCost)/factor).toLocaleString("es-CO",{maximumFractionDigits:2})}</p>}
            </div>}
            {item&&preview!=null&&<p className="text-sm">Costo previsto de inventario · $ {preview.toLocaleString("es-CO")} por {stockUnit}
            {!!item.cost&&Number(unitCost)/factor>item.cost&&<span className="ml-2 rounded-full bg-orange-100 px-2 py-1 text-xs text-orange-900">Por encima del costo actual</span>}</p>}
            {freight===null?<Button type="button" variant="outline" onClick={()=>setFreight("")}><Plus className="size-4"/>Agregar domicilio</Button>:
            <div className="space-y-2 rounded-xl border p-3">
            <div className="flex items-center justify-between"><Label htmlFor="purchase-freight">Domicilio de compra (COP)</Label><Button size="sm" variant="ghost" type="button" onClick={()=>setFreight(null)}>Quitar</Button></div>
            <Input id="purchase-freight" required inputMode="decimal" type="number" min="0.01" max="9999999999" step="0.01" placeholder="Ej. 5000" value={freight} onChange={e=>setFreight(e.target.value)}/>
            <p className="text-xs text-muted-foreground">Se registra automáticamente en Gastos. Si el envío cubre varios insumos, agrégalo solo una vez.</p>
            </div>}
            {(totalCost > 0||shipping>0) && (
              <div className="rounded-lg bg-muted p-3 text-center">
                <p className="text-xs text-muted-foreground">{shipping?formatCOP(totalCost)+" en insumos + "+formatCOP(shipping)+" de domicilio":"Costo total"}</p>
                <p className="text-xl font-bold text-primary">{formatCOP(totalCost+shipping)}</p>
              </div>
            )}

            <div className="space-y-1">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" name="from_caja" className="size-4" />
                ¿Esta compra salió de la caja?
              </label>
              <p className="text-xs text-muted-foreground">
                Al marcar, se descuentan la compra y su domicilio de la misma base y medio de pago.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>¿De qué base sale?</Label>
                <Select name="bolsillo" defaultValue="COMPRAS">
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="COMPRAS">Base de Compras</SelectItem>
                    <SelectItem value="GANANCIA">Base Operativa</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Medio de pago</Label>
                <Select name="metodo" defaultValue="EFECTIVO">
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="EFECTIVO">Efectivo</SelectItem>
                    <SelectItem value="TRANSFERENCIA">Transferencia</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <p className="-mt-2 text-xs text-muted-foreground">
              Solo aplican si la compra salió de la caja.
            </p>

            <div className="space-y-2">
              <Label>Notas</Label>
              <Textarea name="notes" rows={2} placeholder="Dónde compraste, etc." />
            </div>

            {error ? <p className="text-sm font-medium text-destructive">{error}</p> : null}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                Registrar compra
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Diálogo: crear insumo rápido */}
      <Dialog open={newItemDialog} onOpenChange={setNewItemDialog}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Crear insumo nuevo</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleNewItemSubmit} className="space-y-4">
            <PurchaseCategory />
            <div className="space-y-2">
              <Label>Nombre del insumo *</Label>
              <Input name="name" required placeholder="Ej: Carne molida" autoFocus />
            </div>
            <div className="space-y-2">
              <Label>Unidad</Label>
              <Select name="unit" defaultValue="unidad">
                <SelectTrigger>
                  <SelectValue placeholder="Selecciona unidad" />
                </SelectTrigger>
                <SelectContent>
                  {UNITS.map((u) => (
                    <SelectItem key={u} value={u}>
                      {u}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Código de barras</Label>
              <Input
                name="barcode"
                defaultValue={newItemBarcode}
                placeholder="Escanea o escribe (opcional)"
                className="font-mono"
              />
              <p className="text-xs text-muted-foreground">
                Quedará guardado para que la próxima compra se identifique al escanear.
              </p>
            </div>
            {error ? <p className="text-sm font-medium text-destructive">{error}</p> : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setNewItemDialog(false)}>Cancelar</Button>
              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                Crear insumo
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
