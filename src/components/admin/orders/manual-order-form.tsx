"use client";

import { DraftDedication } from "@/components/dedication-editor";
import type { Dedication } from "@/features/orders/dedication";
import { BarrioSelect } from "@/components/barrio-select";
import { obtenerBarrio } from "@/features/delivery/barrios";

import { useMemo, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Banknote, Landmark, Loader2, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { CartAddon } from "@/store/cart";
import type { AddonTipo, PaymentMethod } from "@/types/db";
import { itemKey } from "@/store/cart";
import type {PracticeDraft} from "@/features/orders/training";
import type { createManualOrder } from "@/features/orders/manual-actions";
import type { CourierOption } from "@/features/couriers/types";
import { addonCharged, addonLabel } from "@/lib/addons";
import { formatCOP } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";

export interface ManualProduct {
  id: string;
  name: string;
  price: number;
  image_url: string;
  is_available: boolean;
  addons: (CartAddon & { available?: boolean; tipo?: AddonTipo })[];
}

interface LineItem {
  key: string;
  product: ManualProduct;
  quantity: number;
  addons: CartAddon[];
}

function lineKey(productId: string, addons: CartAddon[]) {
  return itemKey(productId, addons);
}

function lineTotal(line: LineItem): number {
  return (
    (line.product.price +
      line.addons.reduce((s, a) => s + addonCharged(a), 0)) *
    line.quantity
  );
}

export function ManualOrderForm({
  products,
  defaultDeliveryFee,
  couriers,submitAction,onPractice,
}: {
  products: ManualProduct[];
  defaultDeliveryFee: number;
  couriers?: CourierOption[];
} & ({submitAction:typeof createManualOrder;onPractice?:never}|{onPractice:(d:PracticeDraft)=>void;submitAction?:never})) {
  const router = useRouter();

  const [search, setSearch] = useState("");
  const [lines, setLines] = useState<LineItem[]>([]);

  // Diálogo de item
  const [pickerProduct, setPickerProduct] = useState<ManualProduct | null>(null);
  const [pickerQty, setPickerQty] = useState(1);
  const [pickerAddons, setPickerAddons] = useState<Record<string, number>>({});

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [deliveryType, setDeliveryType] = useState<"DOMICILIO" | "RECOGIDA" | "LOCAL">("DOMICILIO");
  const [address, setAddress] = useState("");
  const [courier, setCourier] = useState("");
  const [deliveryFee, setDeliveryFee] = useState(String(defaultDeliveryFee));
  const [feeMode, setFeeMode] = useState("barrio");
  const [subsidy, setSubsidy] = useState("");
  const [barrio, setBarrio] = useState("");
  const tarifa = obtenerBarrio(barrio)?.tarifa;
  const chargeDeliveryFee = feeMode === "charge" || feeMode === "barrio";
  const [deliveryRetained, setDeliveryRetained] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("EFECTIVO");
  // Pago mixto: el efectivo es la fuente de verdad; la transferencia es
  // total − efectivo, así el desglose siempre suma el total aunque cambie.
  const [cashAmount, setCashAmount] = useState("");
  const [dedication, setDedication] = useState<Dedication | null>(null);
  const [notes, setNotes] = useState("");
  const [finalValue, setFinalValue] = useState("");

  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) => p.name.toLowerCase().includes(q));
  }, [products, search]);

  const subtotal = useMemo(
    () => lines.reduce((sum, l) => sum + lineTotal(l), 0),
    [lines]
  );
  const fee = deliveryType === "DOMICILIO" && chargeDeliveryFee ? (feeMode === "barrio" ? tarifa ?? 0 : Number(deliveryFee || 0)) : 0;
  const base = subtotal + fee;
  const finalValueNum =
    finalValue === "" || isNaN(Number(finalValue)) || Number(finalValue) < 0
      ? null
      : Number(finalValue);
  const total = finalValueNum !== null ? finalValueNum : base;

  const cashNum = Number(cashAmount);
  const mixedValid =
    cashAmount !== "" && Number.isFinite(cashNum) && cashNum > 0 && cashNum < total;
  const transferShown =
    cashAmount !== "" && Number.isFinite(cashNum) ? String(Math.round((total - cashNum) * 100) / 100) : "";

  function setTransferAmount(value: string) {
    const n = Number(value);
    setCashAmount(
      value === "" || !Number.isFinite(n) ? "" : String(Math.round((total - n) * 100) / 100)
    );
  }

  function openPicker(product: ManualProduct) {
    setPickerProduct(product);
    setPickerQty(1);
    setPickerAddons({});
  }

  function confirmPicker() {
    if (!pickerProduct) return;
    const addons = pickerProduct.addons
      .map((a) => ({
        id: a.id,
        name: a.name,
        price: a.price,
        quantity: pickerAddons[a.id] ?? 0,
      }))
      .filter((a) => a.quantity > 0);
    const key = lineKey(pickerProduct.id, addons);

    setLines((prev) => {
      const existing = prev.find((l) => l.key === key);
      if (existing) {
        return prev.map((l) =>
          l.key === key ? { ...l, quantity: l.quantity + pickerQty } : l
        );
      }
      return [
        ...prev,
        { key, product: pickerProduct, quantity: pickerQty, addons },
      ];
    });

    setPickerProduct(null);
  }

  async function handleSubmit() {
    if (deliveryType === "DOMICILIO" && (!barrio || address.trim().length < 5)) {
      toast.error("Selecciona el barrio y escribe la dirección de entrega");
      return;
    }
    if (deliveryType === "DOMICILIO" && feeMode === "covered" && (subsidy === "" || Number(subsidy) < 0)) {
      toast.error("Indica cuánto paga Tetsu al repartidor");
      return;
    }
    if (lines.length === 0) {
      toast.error("Agrega al menos un producto");
      return;
    }
    if (paymentMethod === "MIXTO" && !mixedValid) {
      toast.error("En el pago mixto indica cuánto paga en efectivo (mayor que 0 y menor que el total)");
      return;
    }

    if(onPractice){
      if(!Number.isFinite(total)||total<0||fee<0||!Number.isFinite(fee))return toast.error("Revisa los valores");
      onPractice({lines,customerName,customerPhone,address,barrio,courier,deliveryType,paymentMethod,cash:paymentMethod==="MIXTO"?cashNum:null,notes,fee,total,subtotal,pending:feeMode==="pending"||(feeMode==="barrio"&&tarifa==null),subsidy:feeMode==="covered"?Number(subsidy):0});
      return;
    }
    setSaving(true);

    const result = await submitAction(
      {
        customer_name: customerName,
        customer_phone: customerPhone,
        customer_address: address,
        delivery_type: deliveryType,
        courier: deliveryType === "DOMICILIO" && courier ? courier : undefined,
        barrio: deliveryType === "DOMICILIO" ? barrio : undefined,
        tarifa_barrio: feeMode === "barrio",
        delivery_fee: fee,
        delivery_fee_pending: deliveryType === "DOMICILIO" && feeMode === "pending",
        delivery_subsidy: deliveryType === "DOMICILIO" && feeMode === "covered" ? Number(subsidy) : undefined,
        delivery_fee_retained: chargeDeliveryFee && deliveryRetained && (!courier || courier === "external"),
        payment_method: paymentMethod,
        ...(paymentMethod === "MIXTO" ? { cash_amount: cashNum } : {}),
        notes,
        dedication: dedication ?? undefined,
        ...(finalValueNum !== null ? { final_total: finalValueNum } : {}),
      },
      lines.map((l) => ({
        product_id: l.product.id,
        quantity: l.quantity,
        addons: l.addons.map((a) => ({
          addon_id: a.id,
          quantity: a.quantity ?? 1,
        })),
      }))
    );

    setSaving(false);

    if (result.error || !result.orderNumber) {
      toast.error(result.error ?? "No se pudo registrar el pedido");
      return;
    }

    toast.success(`Pedido manual #${String(result.orderNumber).padStart(5, "0")} registrado`);
    router.push("/admin/pedidos");
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_400px]">
      {/* Selector de productos */}
      <Card className="order-2 lg:order-1">
        <CardHeader>
          <CardTitle>1 · Productos</CardTitle>
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              placeholder="Buscar producto…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8"
            />
          </div>
        </CardHeader>
        <CardContent className="grid max-h-[560px] gap-2 overflow-y-auto sm:grid-cols-2">
          {filtered.length === 0 ? (
            <p className="col-span-full py-10 text-center text-sm text-muted-foreground">
              Sin resultados.
            </p>
          ) : (
            filtered.map((product) => (
              <button
                key={product.id}
                type="button"
                disabled={!product.is_available}
                onClick={() => openPicker(product)}
                className={cn(
                  "flex items-center gap-3 rounded-lg border p-2 text-left transition-colors",
                  product.is_available
                    ? "hover:border-primary hover:bg-muted/50"
                    : "cursor-not-allowed opacity-50"
                )}
              >
                {product.image_url ? (
                  <div className="relative size-10 shrink-0 overflow-hidden rounded-md border">
                    <Image
                      src={product.image_url}
                      alt={product.name}
                      fill
                      sizes="40px"
                      className="object-cover"
                    />
                  </div>
                ) : (
                  <div className="size-10 rounded-md border bg-muted" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{product.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {product.is_available ? formatCOP(product.price) : "Agotado"}
                  </span>
                </span>
                {product.is_available ? <Plus className="size-4 shrink-0 text-primary" /> : null}
              </button>
            ))
          )}
        </CardContent>
      </Card>

      {/* Resumen y datos */}
      <div className="order-1 space-y-4 lg:order-2 lg:sticky lg:top-20 lg:self-start">
        <Card>
          <CardHeader>
            <CardTitle>2 · Pedido</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {lines.length === 0 ? (
              <p className="py-6 text-center text-muted-foreground">
                Toca un producto para agregarlo
              </p>
            ) : (
              lines.map((line) => (
                <div key={line.key} className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-semibold">{line.quantity}×</span> {line.product.name}
                    {line.addons.length > 0 ? (
                      <span className="block text-xs text-muted-foreground">
                        + {line.addons.map((a) => addonLabel(a)).join(", ")}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span>{formatCOP(lineTotal(line))}</span>
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                      className="text-destructive hover:opacity-70"
                      aria-label="Quitar"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}

            <Separator />

            <div className="flex justify-between text-muted-foreground">
              <span>Subtotal</span>
              <span>{formatCOP(subtotal)}</span>
            </div>
            <div className="flex items-center justify-between gap-2 text-muted-foreground">
              <span>Domicilio</span>
              <div className="flex items-center gap-2">
                <select aria-label="Cobro del domicilio" className="h-8 rounded-md border bg-background px-1 text-xs"
                  value={feeMode} disabled={deliveryType !== "DOMICILIO"} onChange={(event) => setFeeMode(event.target.value)}>
                  <option value="none">Sin cargo</option>
                  <option value="pending">Por definir</option>
                  <option value="charge">Paga el cliente</option>
                  <option value="barrio">Por barrio</option>
                  <option value="covered">Cubre Tetsu</option>
                </select>
                <Input
                  type="number"
                  min={0}
                  step="any"
                  inputMode="decimal"
                  value={deliveryType === "DOMICILIO" && chargeDeliveryFee ? (feeMode === "barrio" ? fee : deliveryFee) : 0}
                  readOnly={feeMode === "barrio"}
                  disabled={deliveryType !== "DOMICILIO" || !chargeDeliveryFee}
                  onChange={(e) => setDeliveryFee(e.target.value)}
                  className="h-7 w-24 text-right"
                />
              </div>
            </div>
            {deliveryType === "DOMICILIO" && feeMode === "covered" && (
              <label className="grid gap-1 text-sm">Pago acordado al repartidor
                <Input type="number" min="0" step="0.01" required value={subsidy} onChange={(event) => setSubsidy(event.target.value)} />
              </label>
            )}
            {deliveryType === "DOMICILIO" && chargeDeliveryFee && (!courier || courier === "external") ? (
              <div className="flex items-center justify-between gap-2 text-muted-foreground">
                <span>¿Domicilio retenido?</span>
                <button
                  type="button"
                  onClick={() => setDeliveryRetained((v) => !v)}
                  className={cn(
                    "flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors",
                    deliveryRetained
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600"
                      : "text-muted-foreground hover:bg-muted"
                  )}
                >
                  {deliveryRetained ? "Sí, retenido" : "Externo (no retenido)"}
                </button>
              </div>
            ) : null}
            <div className="flex items-center justify-between gap-2 text-muted-foreground">
              <span>
                Valor final
                <span className="block text-[10px] font-normal">
                  Opcional · vacío = total calculado
                </span>
              </span>
              <Input
                type="number"
                min={0}
                step="any"
                inputMode="decimal"
                value={finalValue}
                onChange={(e) => setFinalValue(e.target.value)}
                placeholder={String(base)}
                className="h-7 w-24 text-right"
              />
            </div>
            <div className="flex justify-between text-base font-bold">
              <span>Total</span>
              <span className="text-primary">{formatCOP(total)}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>3 · Cliente</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              <Label>Nombre *</Label>
              <Input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Nombre del cliente" maxLength={80} />
            </div>
            <div className="space-y-1.5">
              <Label>Teléfono</Label>
              <Input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="Opcional" maxLength={30} />
            </div>

            <div className="space-y-1.5">
              <Label>Modalidad</Label>
              <Select value={deliveryType} onValueChange={(v) => setDeliveryType(v as typeof deliveryType)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="DOMICILIO">Domicilio</SelectItem>
                  <SelectItem value="RECOGIDA">Recoge en local</SelectItem>
                  <SelectItem value="LOCAL">Consumo en local</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {deliveryType === "DOMICILIO" ? (
              <div className="space-y-1.5">
                <BarrioSelect value={barrio} onChange={setBarrio} />
                <Label>Dirección *</Label>
                <Input required value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Calle 00 #00-00" maxLength={200} />
              </div>
            ) : null}

            {deliveryType === "DOMICILIO" && couriers && (
              <label className="grid gap-1.5 text-sm font-medium">Domiciliario
                <select value={courier} onChange={(event) => setCourier(event.target.value)}
                  className="h-9 rounded-md border bg-background px-2">
                  <option value="">Asignar más tarde</option>
                  <option value="external">Servicio externo</option>
                  {couriers.map((row) => <option value={row.id} key={row.id}>{row.name}</option>)}
                </select>
                {courier && courier !== "external" && (
                  <span className="text-xs font-normal text-muted-foreground">
                    {feeMode === "pending" || (feeMode === "barrio" && tarifa == null) ? "El pago se confirma antes del despacho." :
                      `El domiciliario gana ${formatCOP(feeMode === "covered" ? Number(subsidy) : fee)} por este pedido.`}
                  </span>
                )}
              </label>
            )}

            <div className="space-y-1.5">
              <Label>Medio de pago *</Label>
              <div role="radiogroup" aria-label="Medio de pago" className="grid grid-cols-3 gap-2">
                {([
                  { value: "EFECTIVO", label: "Efectivo", icons: [Banknote] },
                  { value: "TRANSFERENCIA", label: "Transferencia", icons: [Landmark] },
                  { value: "MIXTO", label: "Mixto", icons: [Banknote, Landmark] },
                ] as const).map(({ value, label, icons }) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={paymentMethod === value}
                    onClick={() => setPaymentMethod(value)}
                    className={cn(
                      "flex flex-col items-center justify-center gap-1 rounded-lg border px-2 py-2.5 text-sm font-medium transition-colors",
                      paymentMethod === value
                        ? "border-primary bg-primary/10 text-primary"
                        : "text-muted-foreground hover:border-foreground/30"
                    )}
                  >
                    <span className="flex items-center gap-1">
                      {icons.map((Icon, i) => (
                        <Icon key={i} className="size-4" aria-hidden />
                      ))}
                    </span>
                    {label}
                  </button>
                ))}
              </div>

              {paymentMethod === "MIXTO" ? (
                <div className="space-y-2 rounded-lg border bg-muted/40 p-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="manual-cash">Efectivo</Label>
                      <Input
                        id="manual-cash"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="any"
                        value={cashAmount}
                        onChange={(e) => setCashAmount(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="manual-transfer">Transferencia</Label>
                      <Input
                        id="manual-transfer"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="any"
                        value={transferShown}
                        onChange={(e) => setTransferAmount(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <p
                      className={cn(
                        "text-xs",
                        cashAmount !== "" && !mixedValid ? "text-destructive" : "text-muted-foreground"
                      )}
                    >
                      {cashAmount !== "" && !mixedValid
                        ? `Cada parte debe ser mayor que 0 y sumar ${formatCOP(total)}.`
                        : `Suman el total: ${formatCOP(total)}. Al escribir una parte, la otra se completa sola.`}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setCashAmount(String(Math.round(total / 2)))}
                      disabled={total <= 0}
                    >
                      50 / 50
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label>Nota</Label>
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={300} placeholder="Sin cebolla, referencias…" />
            </div>
            {!onPractice && <DraftDedication value={dedication} onChange={setDedication} />}

            <Button size="lg" className="w-full" disabled={saving || lines.length === 0 || (paymentMethod === "MIXTO" && !mixedValid)} onClick={handleSubmit}>
              {saving ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Registrando…
                </>
              ) : (
                `${onPractice?"Crear prueba":"Registrar pedido"} · ${formatCOP(total)}`
              )}
            </Button>
            <p className="text-center text-xs text-muted-foreground">
              {onPractice?"Solo en esta sesión · sin venta ni descuento de stock":"Aparecerá en Pedidos en vivo como MANUAL (Confirmado)"}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Diálogo cantidad + adicionales */}
      <Dialog open={Boolean(pickerProduct)} onOpenChange={(o) => !o && setPickerProduct(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{pickerProduct?.name}</DialogTitle>
          </DialogHeader>

          <div className="flex items-center justify-between">
            <span className="font-bold">{formatCOP(pickerProduct?.price ?? 0)}</span>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="icon" className="size-8" onClick={() => setPickerQty((q) => Math.max(1, q - 1))}>−</Button>
              <span className="w-8 text-center font-medium">{pickerQty}</span>
              <Button variant="outline" size="icon" className="size-8" onClick={() => setPickerQty((q) => Math.min(50, q + 1))}>+</Button>
            </div>
          </div>

          {pickerProduct && pickerProduct.addons.length > 0 ? (
            <div className="space-y-2">
              <p className="text-sm font-medium">Adicionales · cantidad</p>
              {pickerProduct.addons.map((addon) => {
                const qty = pickerAddons[addon.id] ?? 0;
                const noStock = addon.available === false;
                return (
                  <div
                    key={addon.id}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-lg border p-2.5 text-sm",
                      noStock ? "border-dashed opacity-50" : "border"
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-medium">{addon.name}</span>·{" "}
                      <span className="shrink-0 text-muted-foreground">+{formatCOP(addon.price)}</span>
                      {noStock ? (
                        <span className="text-[10px] font-semibold text-destructive">Sin stock</span>
                      ) : null}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-7"
                        disabled={noStock || qty <= 0}
                        onClick={() =>
                          setPickerAddons((prev) => {
                            const next = { ...prev };
                            if (qty <= 1) delete next[addon.id];
                            else next[addon.id] = qty - 1;
                            return next;
                          })
                        }
                      >
                        −
                      </Button>
                      <span className="w-7 text-center font-semibold">{qty}</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-7"
                        disabled={noStock || qty >= 10}
                        onClick={() =>
                          setPickerAddons((prev) => ({ ...prev, [addon.id]: qty + 1 }))
                        }
                      >
                        +
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}

          <Button size="lg" onClick={confirmPicker}>
            Agregar{" "}
            {pickerProduct
              ? `· ${formatCOP(
                  (pickerProduct.price +
                    pickerProduct.addons.reduce(
                      (s, a) =>
                        s + addonCharged({ ...a, quantity: pickerAddons[a.id] ?? 0 }),
                      0
                    )) *
                    pickerQty
                )}`
              : ""}
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
