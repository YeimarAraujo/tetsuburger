"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { savePacks } from "@/features/inventory/pack-actions";
import { packLabel, reorder } from "@/features/inventory/packs";
import type { ItemRow } from "./inventory-manager";
import { toast } from "sonner";
import { PackagePlus } from "lucide-react";

export function PackEditor({ item }: { item: ItemRow }) {
  const [open, show] = useState(false);
  const [pending, start] = useTransition();
  const config = item.profile;
  const initial = () =>
    config?.packs.map((p) => ({ ...p, factor: String(p.factor) })) ?? [];
  const [rows, set] = useState(initial);
  const [days, coverage] = useState(String(config?.coverage_days ?? 3));
  const [error, warn] = useState("");
  const preferred = config?.packs[0];
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!pending) {
          show(v);
          set(initial());
          coverage(String(config?.coverage_days ?? 3));
          warn("");
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="mt-3 w-full min-w-0">
          <PackagePlus />
          <span className="truncate">
            {preferred ? packLabel(preferred, item.unit) : "Presentaciones"}
          </span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Presentaciones · {item.name}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Inventario en {item.unit}. La primera opción se selecciona al comprar.
        </p>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            warn("");
            start(async () => {
              try {
                const result = await savePacks({
                  inventory_item_id: item.id,
                  revision: config?.revision ?? null,
                  coverage_days: Number(days),
                  packs: rows.map((p) => ({ ...p, factor: Number(p.factor) })),
                });
                if (result.error) return warn(result.error);
                show(false);
                toast.success("Presentaciones guardadas sin mover inventario.");
              } catch {
                warn(
                  "No se pudo confirmar. Actualiza antes de intentar de nuevo.",
                );
              }
            });
          }}
        >
          <fieldset disabled={pending} className="grid gap-3 text-sm">
            {rows.map((row, index) => {
              const update = (field: string, value: string) =>
                set(
                  rows.map((r) =>
                    r.id === row.id ? { ...r, [field]: value } : r,
                  ),
                );
              return (
                <div
                  key={row.id}
                  className="grid gap-3 rounded-2xl border bg-muted/30 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    {index === 0 ? (
                      <b>Predeterminada</b>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          set([row, ...rows.filter((r) => r !== row)])
                        }
                      >
                        Usar por defecto
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => set(rows.filter((r) => r !== row))}
                    >
                      Quitar
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label>
                      Presentación
                      <Input
                        required
                        maxLength={30}
                        value={row.name}
                        placeholder="Paquete"
                        onChange={(e) => update("name", e.target.value)}
                      />
                    </label>
                    <label>
                      Contenido ({item.unit})
                      <Input
                        required
                        type="number"
                        min="0.001"
                        max={1000000}
                        step="0.001"
                        value={row.factor}
                        placeholder="6"
                        onChange={(e) => update("factor", e.target.value)}
                      />
                    </label>
                  </div>
                  <label>
                    Proveedor opcional
                    <Input
                      maxLength={60}
                      value={row.supplier}
                      onChange={(e) => update("supplier", e.target.value)}
                    />
                  </label>
                </div>
              );
            })}
            <Button
              disabled={rows.length >= 30}
              type="button"
              variant="outline"
              onClick={() =>
                set([
                  ...rows,
                  {
                    id: crypto.randomUUID(),
                    name: "Paquete",
                    supplier: "",
                    factor: "",
                  },
                ])
              }
            >
              Agregar presentación
            </Button>
            <label>
              Días de cobertura para sugerir compras
              <Input
                required
                type="number"
                min={1}
                max={60}
                value={days}
                onChange={(e) => coverage(e.target.value)}
              />
            </label>
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <Button type="submit">
              {pending ? "Guardando…" : "Guardar presentaciones"}
            </Button>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Restock({ items }: { items: ItemRow[] }) {
  const alerts = items
    .filter((i) => i.lastCount && i.used != null)
    .map((i) => ({
      i,
      p: i.profile?.packs[0],
      days: i.profile?.coverage_days ?? 3,
    }))
    .map((a) => ({
      ...a,
      ...reorder(a.i.used!, a.i.current_stock, a.i.min_stock, a.days, a.p),
    }))
    .filter((a) => a.missing > 0)
    .sort(
      (a, b) => Number(a.i.current_stock > 0) - Number(b.i.current_stock > 0),
    );
  const withoutCount = items.filter((i) => !i.lastCount).length;
  return (
    <section className="grid gap-3">
      <h2 className="font-semibold">Reposición sugerida · {alerts.length}</h2>
      <p className="text-sm text-muted-foreground">
        Promedio de recetas entregadas, comidas y cortesías de los 28 días
        anteriores. Se respeta el mínimo configurado. Verifica el stock antes de
        comprar.
      </p>
      {withoutCount > 0 && (
        <p className="text-sm">
          {withoutCount} insumos pendientes de conteo físico.
        </p>
      )}
      {items.some((i) => i.used == null) && (
        <p role="alert">No se pudo leer el consumo. Actualiza el inventario.</p>
      )}
      {!alerts.length &&
        !withoutCount &&
        items.every((i) => i.used != null) && (
          <p>Las existencias cubren los objetivos actuales.</p>
        )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {alerts.map(({ i, p, days, daily, missing, packages }) => (
          <article
            key={i.id}
            className="grid content-start gap-2 rounded-2xl border bg-card p-4 text-sm"
          >
            <strong>{i.name}</strong>
            <span>
              Quedan {i.current_stock} {i.unit} ·{" "}
              {daily
                ? daily.toLocaleString("es-CO", { maximumFractionDigits: 3 }) +
                  " al día"
                : "Según mínimo"}
            </span>
            <span>
              Faltan {missing} {i.unit} · Objetivo {days} días
            </span>
            <strong className="rounded-lg bg-orange-500/10 p-2">
              {p
                ? packages + " × " + packLabel(p, i.unit)
                : "Reponer " + missing + " " + i.unit}
            </strong>
            <PackEditor item={i} />
          </article>
        ))}
      </div>
    </section>
  );
}
