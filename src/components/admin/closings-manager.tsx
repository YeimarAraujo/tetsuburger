"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarCheck, Loader2, Lock, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { closeDay, deleteClosing } from "@/features/closings/actions";
import { formatCOP, formatDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { InfoTip } from "@/components/ui/info-tip";
import { CourierSettlementCard } from "@/components/admin/courier-settlements";
import type { CourierSettlement } from "@/features/couriers/types";

export interface ClosingRow {
  id: string;
  closing_date: string;
  orders_count: number;
  sales_total: number;
  expenses_total: number;
  estimated_profit: number;
  details: Record<string, unknown>;
}

function bogotaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function ClosingsManager({ rows, settlements }: { rows: ClosingRow[]; settlements: CourierSettlement[] }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [closingDate, setClosingDate] = useState(bogotaToday());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate() {
    setSaving(true);
    setError(null);

    const result = await closeDay(closingDate);
    setSaving(false);

    if (result.error) {
      setError(result.error);
      return;
    }

    toast.success(`Cierre del ${closingDate} creado correctamente`);
    setDialogOpen(false);
    startTransition(() => router.refresh());
  }

  async function handleDelete(id: string, date: string) {
    if (!confirm(`¿Eliminar el cierre del ${date}? Podrás crearlo de nuevo si es necesario.`)) return;

    const result = await deleteClosing(id);

    if (result.error) {
      toast.error(result.error);
      return;
    }

    toast.success(`Cierre del ${date} eliminado`);
    startTransition(() => router.refresh());
  }

  return (
    <>
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-muted-foreground">
            Si recreas un cierre, las entregas y los pagos registrados de sus domiciliarios se conservan.
          </p>
        </div>
        <Button onClick={() => setDialogOpen(true)}>
          <Plus className="size-4" />
          Cerrar día
        </Button>
      </div>

      {/* Lista */}
      <div className="space-y-3">
        {rows.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-muted-foreground">
              No hay cierres registrados aún.
            </CardContent>
          </Card>
        ) : (
          rows.map((row) => (
            <Card key={row.id}>
              <CardContent className="flex flex-wrap items-center gap-4 py-4">
                <div className="flex items-center gap-3">
                  <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10">
                    <CalendarCheck className="size-5 text-primary" />
                  </div>
                  <div>
                    <p className="font-bold">{formatDate(`${row.closing_date}T12:00:00Z`)}</p>
                    <p className="text-xs text-muted-foreground">
                      {row.orders_count} pedidos
                    </p>
                    {row.details?.caja_esperada !== undefined ? (
                      <p className="text-xs text-muted-foreground">
                        Efectivo esperado: {formatCOP(Number(row.details.caja_esperada))}
                      </p>
                    ) : null}
                    {Number(row.details?.domicilios_sin_asignacion ?? 0) > 0 && (
                      <p className="text-xs text-amber-700 dark:text-amber-300">
                        {String(row.details.domicilios_sin_asignacion)} domicilios entregados sin asignación
                      </p>
                    )}
                  </div>
                </div>

                <div className="ml-auto grid grid-cols-4 gap-6 text-right">
                  <div>
                    <p className="flex items-center justify-end gap-1 text-xs text-muted-foreground">
                      Ventas
                      <InfoTip
                        content={{
                          what: row.details.sales_date_basis === "delivered_at"
                            ? "Ventas de productos entregados en esta fecha, según la hora de Bogotá."
                            : "Ventas de productos entregados y creados en la fecha del cierre histórico.",
                          formula: "Σ (subtotal − ajuste) de pedidos del día",
                        }}
                      />
                    </p>
                    <p className="font-semibold text-emerald-600">
                      {formatCOP(Number(row.sales_total))}
                    </p>
                  </div>
                  <div>
                    <p className="flex items-center justify-end gap-1 text-xs text-muted-foreground">
                      Costo vendido
                      <InfoTip
                        content={{
                          what: "Valor de los insumos y empaques de lo vendido ese día, según el costo configurado por producto.",
                          formula: "Σ (cantidad vendida × costo del producto)",
                        }}
                      />
                    </p>
                    <p className="font-semibold text-fuchsia-600">
                      {formatCOP(Number(row.details?.cogs_total ?? 0))}
                    </p>
                  </div>
                  <div>
                    <p className="flex items-center justify-end gap-1 text-xs text-muted-foreground">
                      Gastos
                      <InfoTip
                        content={{
                          what: "Gastos operativos del día, incluidos los domicilios que cubre Tetsu en pedidos entregados.",
                          formula: "Gastos operativos + domicilios cubiertos",
                        }}
                      />
                    </p>
                    <p className="font-semibold text-red-600">
                      {formatCOP(Number(row.expenses_total))}
                    </p>
                    {Number(row.details.delivery_subsidy ?? 0) > 0 && <p className="text-xs text-muted-foreground">
                      Incluye {formatCOP(Number(row.details.delivery_subsidy))} de reparto
                    </p>}
                  </div>
                  <div>
                    <p className="flex items-center justify-end gap-1 text-xs text-muted-foreground">
                      Utilidad
                      <InfoTip
                        content={{
                          what: "Ganancia del día después de descontar el costo de lo vendido y los gastos.",
                          formula: "ventas − costo de lo vendido − gastos",
                        }}
                      />
                    </p>
                    <p className={`font-bold ${Number(row.estimated_profit) >= 0 ? "text-blue-600" : "text-red-600"}`}>
                      {formatCOP(Number(row.estimated_profit))}
                    </p>
                  </div>
                </div>

                <Badge variant="secondary" className="gap-1">
                  <Lock className="size-3" />
                  Inmutable
                </Badge>

                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => handleDelete(row.id, row.closing_date)}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </CardContent>
              {settlements.some((settlement) => settlement.closing_date === row.closing_date) && (
                <div className="space-y-2 px-4 pb-4">
                  <h3 className="text-sm font-semibold">Liquidación de domiciliarios</h3>
                  {settlements.filter((settlement) => settlement.closing_date === row.closing_date)
                    .map((settlement) => <CourierSettlementCard key={settlement.id} row={settlement} />)}
                </div>
              )}
            </Card>
          ))
        )}
      </div>

      {/* Diálogo */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Cerrar el día</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Se guardarán las ventas, los costos, el efectivo esperado y los gastos del día.
              Las entregas pendientes de liquidar se agruparán por domiciliario según su fecha de entrega en Bogotá.
            </p>
            <div className="space-y-2">
              <Label htmlFor="closing-date">Fecha a cerrar</Label>
              <Input
                id="closing-date"
                type="date"
                value={closingDate}
                onChange={(e) => setClosingDate(e.target.value)}
                max={bogotaToday()}
              />
            </div>

            {rows.some((r) => r.closing_date === closingDate) ? (
              <p className="text-sm font-medium text-amber-600">
                Ya existe un cierre para esta fecha.
              </p>
            ) : null}

            {error ? (
              <p className="text-sm font-medium text-destructive">{error}</p>
            ) : null}

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setDialogOpen(false)}>
                Cancelar
              </Button>
              <Button
                onClick={handleCreate}
                disabled={saving || rows.some((r) => r.closing_date === closingDate)}
              >
                {saving ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <CalendarCheck className="size-4" />
                )}
                Cerrar día
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
