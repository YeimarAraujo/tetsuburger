"use client";

import { dailyItem } from "@/features/inventory/control";
import { PurchaseCategory } from "./purchase-category";
import { categoryLabel } from "@/features/finance/purchases";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, AlertTriangle, ArrowDownCircle, ArrowUpCircle, Loader2, Pencil, Plus, RefreshCw, Search, X } from "lucide-react";
import { toast } from "sonner";
import { changeInventoryVisibility, createInventoryItem, updateInventoryItem, registerMovement } from "@/features/inventory/actions";
import { formatPaymentCOP } from "@/lib/format";
import { BarcodeCameraButton } from "@/components/admin/barcode-camera";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { UNITS } from "@/lib/units";

/** Minúsculas y sin tildes: "pina" encuentra "Piña". */
function normalize(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

import {PackEditor} from "./pack-editor";
import type {PackProfile} from "@/features/inventory/packs";
export interface ItemRow {
  profile?:PackProfile;
  fixedRecipes?:number;
  used?:number;
  is_active:boolean;
  updated_at:string;
  storage_zone?:string;
  daily_count?:boolean|null;
  lastCount?:string;
  id: string;
  purchase_category: string | null;
  name: string;
  unit: string;
  current_stock: number;
  min_stock: number;
  cost: number;
  barcode: string | null;
}

export interface MovementRow {
  id: string;
  inventory_item_id: string;
  movement_type: string;
  quantity: number;
  reference: string;
  created_at: string;
  item?: { name: string } | null;
}

export function InventoryManager({
  items: allItems,
  movements,
}: {
  items: ItemRow[];
  movements: MovementRow[];
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [itemDialog, setItemDialog] = useState(false);
  const [moveDialog, setMoveDialog] = useState(false);
  const [editing, setEditing] = useState<ItemRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [barcodeValue, setBarcodeValue] = useState("");
  const [search, setSearch] = useState("");
  const [onlyLow, setOnlyLow] = useState(false);

  const [archived,setArchived]=useState(false);
  const [selecting,setSelecting]=useState(false);
  const [selection,setSelection]=useState<string[]>([]);
  const [confirming,setConfirming]=useState(false);
  const [changing,change]=useTransition();
  const [archiveError,setArchiveError]=useState("");
  const activeItems=useMemo(()=>allItems.filter(i=>i.is_active),[allItems]);
  const items=useMemo(()=>archived?allItems.filter(i=>!i.is_active):activeItems,[archived,allItems,activeItems]);
  const chosen=items.filter(i=>selection.includes(i.id));
  function toggleSelection(id:string){
    setSelection(prev=>prev.includes(id)?prev.filter(value=>value!==id):[...prev,id]);
  }
  function applyChange(){
    change(async()=>{
      setArchiveError("");
      try{
        const result=await changeInventoryVisibility(chosen.map(i=>i.id),archived);
        if(result.error){setArchiveError(result.error);return;}
        toast.success((archived?"Insumos restaurados · ":"Insumos archivados · ")+chosen.length);
        setSelection([]);setSelecting(false);setConfirming(false);router.refresh();
      }catch{setArchiveError("No se pudo confirmar el cambio. Actualiza la lista.");}
    });
  }

  const lowCount = useMemo(
    () => items.filter((i) => i.current_stock <= i.min_stock).length,
    [items]
  );

  const visibleItems = useMemo(() => {
    const q = normalize(search.trim());
    return items.filter((i) => {
      if (onlyLow && i.current_stock > i.min_stock) return false;
      if (!q) return true;
      return normalize(i.name).includes(q) || normalize(i.barcode ?? "").includes(q);
    });
  }, [items, search, onlyLow]);

  const filtering = search.trim() !== "" || onlyLow;

  function openCreateItem() {
    setEditing(null);
    setError(null);
    setBarcodeValue("");
    setItemDialog(true);
  }

  function openEditItem(item: ItemRow) {
    setEditing(item);
    setError(null);
    setBarcodeValue(item.barcode ?? "");
    setItemDialog(true);
  }

  async function handleItemSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const fd = new FormData(e.currentTarget);
    const payload = {
      daily_count:fd.get("daily_count")==="auto"?null:fd.get("daily_count")==="yes",
      storage_zone:String(fd.get("storage_zone")??""),
      purchase_category: String(fd.get("purchase_category") ?? "") || null,
      name: String(fd.get("name") ?? ""),
      unit: editing?.unit ?? String(fd.get("unit") ?? "unidad"),
      current_stock: String(fd.get("current_stock") ?? "0"),
      min_stock: String(fd.get("min_stock") ?? "0"),
      cost: String(fd.get("cost") ?? "0"),
      barcode: String(fd.get("barcode") ?? ""),
    };

    const result = editing
      ? await updateInventoryItem(editing.id, payload)
      : await createInventoryItem(payload);

    setSaving(false);
    if (result.error) { setError(result.error); return; }

    toast.success(editing ? "Item actualizado" : "Item creado");
    setItemDialog(false);
    startTransition(() => router.refresh());
  }

  async function handleMoveSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const fd = new FormData(e.currentTarget);
    const payload = {
      inventory_item_id: String(fd.get("inventory_item_id") ?? ""),
      movement_type: String(fd.get("movement_type") ?? "ENTRADA"),
      quantity: String(fd.get("quantity") ?? "0"),
      reference: String(fd.get("reference") ?? ""),
    };

    const result = await registerMovement(payload);
    setSaving(false);
    if (result.error) { setError(result.error); return; }

    toast.success("Movimiento registrado");
    setMoveDialog(false);
    startTransition(() => router.refresh());
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {activeItems.length} insumos activos
        </p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => { setError(null); setMoveDialog(true); }}>
            <RefreshCw className="size-4" />
            Movimiento
          </Button>
          <Button onClick={openCreateItem}>
            <Plus className="size-4" />
            Nuevo insumo
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" aria-pressed={archived} onClick={()=>{
          setArchived(!archived);setSelection([]);setSelecting(false);setOnlyLow(false);setSearch("");
        }}>{archived?"Volver a activos":"Archivados ("+(allItems.length-activeItems.length)+")"}</Button>
        <Button variant="outline" size="sm" aria-pressed={selecting} onClick={()=>{setSelecting(!selecting);setSelection([])}}>
          {selecting?"Cancelar selección":"Seleccionar varios"}
        </Button>
        {selecting&&<Button size="sm" disabled={!chosen.length} onClick={()=>{setArchiveError("");setConfirming(true)}}>
          {archived?"Restaurar":"Archivar"} ({chosen.length})
        </Button>}
      </div>
      <Dialog open={confirming} onOpenChange={v=>{if(!changing)setConfirming(v)}}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{archived?"Restaurar insumos":"Archivar insumos"}</DialogTitle></DialogHeader>
          <ul className="max-h-48 overflow-auto rounded-xl bg-muted p-3 text-sm">{chosen.map(i=><li className="py-1" key={i.id}>{i.name} · {i.current_stock} {i.unit}</li>)}</ul>
          <p className="text-sm">{archived?"Volverán a aparecer en existencias, compras y conteos.":"Dejarán de aparecer en existencias, compras y conteos. Puedes restaurarlos desde Archivados."} Se conservan los pedidos y movimientos históricos.</p>
          {archiveError&&<p role="alert" className="text-sm text-destructive">{archiveError} No se cambió el lote.</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={changing} onClick={()=>setConfirming(false)}>Cancelar</Button>
            <Button disabled={!chosen.length||changing} onClick={applyChange}>{changing?"Procesando…":archived?"Restaurar":"Archivar"} ({chosen.length})</Button>
          </div>
        </DialogContent>
      </Dialog>
      {/* Búsqueda y filtro */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setSearch("")}
            placeholder="Buscar por nombre o código de barras…"
            aria-label="Buscar insumo por nombre o código de barras"
            className="h-9 pl-8"
          />
        </div>
        <Button
          type="button"
          disabled={archived}
          variant={onlyLow ? "secondary" : "outline"}
          aria-pressed={onlyLow}
          onClick={() => setOnlyLow((v) => !v)}
          className="h-9"
        >
          <AlertTriangle className="size-4" />
          Stock bajo ({lowCount})
        </Button>
        {filtering ? (
          <Button
            type="button"
            variant="ghost"
            className="h-9"
            onClick={() => {
              setSearch("");
              setOnlyLow(false);
            }}
          >
            <X className="size-4" />
            Limpiar
          </Button>
        ) : null}
      </div>
      {filtering ? (
        <p className="-mt-1 text-xs text-muted-foreground" aria-live="polite">
          {visibleItems.length} de {items.length} insumos
        </p>
      ) : null}

      {/* Items */}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {visibleItems.map((item) => {
          const low = !archived&&item.current_stock <= item.min_stock;
          return (
            <div
              key={item.id}
              className={`rounded-lg border bg-card p-3 ${low ? "border-amber-500/60" : ""}`}
            >
              {selecting&&<label className="mb-2 flex cursor-pointer items-center gap-2 rounded-lg bg-muted p-2 text-xs">
                <input type="checkbox" className="size-4 accent-orange-600" checked={selection.includes(item.id)} aria-label={"Seleccionar "+item.name} onChange={()=>toggleSelection(item.id)}/>Seleccionar
              </label>}
              <div className="mb-2 flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                <Badge variant="secondary">{dailyItem(item)?"Diario":"Semanal"}</Badge>
                {item.lastCount?"Conteo · "+item.lastCount:"Sin conteo físico"}
              </div>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold leading-tight" title={item.name}>
                    {item.name}
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {item.unit} · {categoryLabel(item.purchase_category)}
                    {item.barcode ? <span className="font-mono"> · {item.barcode}</span> : null}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {low ? (
                    <Badge variant="outline" className="gap-1 px-1.5 text-[10px] text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="size-3" />
                      Bajo
                    </Badge>
                  ) : null}
                  {!archived&&<Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => openEditItem(item)}
                    aria-label={`Editar ${item.name}`}
                  >
                    <Pencil className="size-3.5" />
                  </Button>}
                </div>
              </div>
              <dl className="mt-2 grid grid-cols-3 gap-2 border-t pt-2 text-[11px]">
                <div>
                  <dt className="text-muted-foreground">Stock</dt>
                  <dd className={`text-sm font-bold tabular-nums ${low ? "text-amber-700 dark:text-amber-400" : ""}`}>
                    {item.current_stock}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Mínimo</dt>
                  <dd className="text-sm tabular-nums text-muted-foreground">{item.min_stock}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Costo/u</dt>
                  <dd className="truncate text-sm font-semibold tabular-nums text-price">{formatPaymentCOP(item.cost)}</dd>
                </div>
              </dl>
              {!!item.fixedRecipes&&<p className="mt-2 text-xs text-orange-800 dark:text-orange-300">Recetas con costo fijo · {item.fixedRecipes}. Revisa la ficha del producto.</p>}
              {item.is_active&&<PackEditor item={item}/>}
              {!selecting&&<Button size="sm" variant="ghost" className="mt-1 w-full" onClick={()=>{setSelection([item.id]);setArchiveError("");setConfirming(true)}}>{archived?<ArchiveRestore/>:<Archive/>}{archived?"Restaurar":"Archivar"}</Button>}
            </div>
          );
        })}

        {items.length === 0 ? (
          <div className="col-span-full rounded-xl border border-dashed p-10 text-center text-muted-foreground">
            {archived?"No hay insumos archivados.":"No hay insumos activos."}
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="col-span-full rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            {onlyLow && !search.trim()
              ? "Ningún insumo está en stock bajo."
              : `Sin resultados${search.trim() ? ` para “${search.trim()}”` : ""}.`}
          </div>
        ) : null}
      </div>

      {/* Historial de movimientos */}
      <Card>
        <CardHeader>
          <CardTitle>Últimos movimientos</CardTitle>
        </CardHeader>
        <CardContent>
          {movements.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin movimientos registrados</p>
          ) : (
            <div className="space-y-2">
              {movements.slice(0, 10).map((m) => (
                <div key={m.id} className="flex items-center justify-between border-b pb-2 last:border-0">
                  <div className="flex items-center gap-3">
                    {m.movement_type === "ENTRADA" ? (
                      <ArrowUpCircle className="size-4 text-emerald-600" />
                    ) : m.movement_type === "SALIDA" ? (
                      <ArrowDownCircle className="size-4 text-red-600" />
                    ) : (
                      <RefreshCw className="size-4 text-blue-600" />
                    )}
                    <div>
                      <p className="text-sm font-medium">{m.item?.name ?? "—"}</p>
                      <p className="text-xs text-muted-foreground">{m.reference || "Sin referencia"}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className={`text-sm font-bold ${m.movement_type === "SALIDA" ? "text-red-600" : "text-emerald-600"}`}>
                      {m.movement_type === "SALIDA" ? "-" : m.quantity < 0 ? "" : "+"}{m.quantity}
                    </p>
                    <p className="text-[10px] text-muted-foreground">{m.movement_type}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Diálogo: crear/editar item */}
      <Dialog open={itemDialog} onOpenChange={setItemDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Editar insumo" : "Nuevo insumo"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleItemSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label>Nombre *</Label>
              <Input name="name" defaultValue={editing?.name ?? ""} required placeholder="Ej: Carne molida" />
            </div>
            <PurchaseCategory value={editing?.purchase_category} />
            <label className="grid gap-2 text-sm">Cierre rápido diario
              <select className="rounded-lg border bg-background p-2" name="daily_count" defaultValue={editing?.daily_count==null?"auto":editing.daily_count?"yes":"no"}>
                <option value="auto">Automático según categoría</option>
                <option value="yes">Incluir en el cierre rápido</option>
                <option value="no">Solo conteo completo</option>
              </select>
            </label>
            <label className="grid gap-2 text-sm">Zona de almacenamiento<Input name="storage_zone" maxLength={50} placeholder="Ej. Nevera, congelador o despensa" defaultValue={editing?.storage_zone??""}/></label>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Unidad</Label>
                <Select disabled={!!editing} name="unit" defaultValue={editing?.unit || "unidad"}>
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
                <Label>Stock actual</Label>
                <Input name="current_stock" readOnly={!!editing} title="Para cambiar existencias usa un movimiento o el conteo físico" type="number" min={0} step="any" defaultValue={editing?.current_stock ?? 0} />
              </div>
              <div className="space-y-2">
                <Label>Stock mínimo</Label>
                <Input name="min_stock" type="number" min={0} step="any" defaultValue={editing?.min_stock ?? 5} />
              </div>
              <div className="space-y-2">
                <Label>Costo / unidad (COP)</Label>
                <Input name="cost" type="number" min={0} step="any" inputMode="decimal" defaultValue={editing?.cost ?? 0} placeholder="0" />
              </div>
            </div>
            <p className="-mt-2 text-xs text-muted-foreground">
              El costo se actualiza solo al registrar compras. Se usa para calcular
              el costo de los productos según sus consumos.
            </p>
            <div className="space-y-2">
              <Label>Código de barras</Label>
              <div className="flex gap-2">
                <Input
                  name="barcode"
                  value={barcodeValue}
                  onChange={(e) => setBarcodeValue(e.target.value)}
                  placeholder="Escanea o escribe (opcional)"
                  className="font-mono"
                />
                <BarcodeCameraButton onDetected={(code) => setBarcodeValue(code)} />
              </div>
              <p className="text-xs text-muted-foreground">
                Con el lector USB basta apuntar al campo. Con el teléfono usa «Escanear».
              </p>
            </div>
            {error ? <p className="text-sm font-medium text-destructive">{error}</p> : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setItemDialog(false)}>Cancelar</Button>
              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                {editing ? "Guardar" : "Crear"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Diálogo: registrar movimiento */}
      <Dialog open={moveDialog} onOpenChange={setMoveDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Registrar movimiento</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleMoveSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label>Insumo *</Label>
              <Select name="inventory_item_id" required>
                <SelectTrigger>
                  <SelectValue placeholder="Selecciona…" />
                </SelectTrigger>
                <SelectContent>
                  {activeItems.map((i) => (
                    <SelectItem key={i.id} value={i.id}>{i.name} ({i.current_stock} {i.unit})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Tipo *</Label>
                <Select name="movement_type" defaultValue="ENTRADA">
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ENTRADA">Entrada (compra)</SelectItem>
                    <SelectItem value="SALIDA">Salida (uso/desperdicio)</SelectItem>
                    <SelectItem value="AJUSTE">Ajuste (conteo físico)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Cantidad *</Label>
                <Input name="quantity" type="number" min={0} step="0.001" required placeholder="0" />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Referencia</Label>
              <Textarea name="reference" rows={2} placeholder="Ej: Compra en Distribuidora XYZ" />
            </div>
            {error ? <p className="text-sm font-medium text-destructive">{error}</p> : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setMoveDialog(false)}>Cancelar</Button>
              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                Registrar
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
