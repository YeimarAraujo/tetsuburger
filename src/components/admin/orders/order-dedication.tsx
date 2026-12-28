"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { MailPlus, Pencil, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DedicationEditor } from "@/components/dedication-editor";
import { type Entry } from "@/features/orders/dedication";
import {
  listDedications,
  saveDedication,
  printDedication,
} from "@/features/orders/print-actions";

const active = (state: string | null) =>
  state === "queued" || state === "dispatching";
const labels: Record<string, string> = {
  queued: "En cola",
  dispatching: "Enviando…",
  sent: "Enviada · verifica el papel",
  confirmed: "Impresión confirmada",
  failed: "No enviada",
  unknown: "Resultado incierto · verifica el papel",
  modified: "Cambios sin imprimir",
  cancelled: "Impresión cancelada",
};
export function useDedications(orders: { id: string }[]) {
  const ids = orders.map((o) => o.id).join(",");
  const [entries, set] = useState<Record<string, Entry> | null>(null);
  const seq = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++seq.current;
    const rows = ids
      ? await listDedications(ids.split(",")).catch(() => null)
      : [];
    if (seq.current === current && rows)
      set(
        rows
          ? Object.fromEntries(rows.map((row) => [row.order_id, row]))
          : null,
      );
  }, [ids]);
  const pending =
    entries && Object.values(entries).some((e) => active(e.state));
  useEffect(() => {
    const timer = setTimeout(() => void refresh(), 0);
    return () => clearTimeout(timer);
  }, [refresh]);
  useEffect(() => {
    const update = () => {
      if (!document.hidden) void refresh();
    };
    const timer = setInterval(update, pending ? 4000 : 30000);
    window.addEventListener("focus", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, [refresh, pending]);
  return { entries, refresh };
}
export function OrderDedication({
  order,
  board,
}: {
  order: { id: string; status: string; origin: string; order_number: number };
  board: ReturnType<typeof useDedications>;
}) {
  const [editor, open] = useState<{ entry?: Entry } | null>(null);
  const [busy, wait] = useState(false);
  const entry = board.entries?.[order.id];
  if (order.origin === "PRUEBA" || order.status === "CANCELADO") return null;
  if (!board.entries)
    return (
      <button
        type="button"
        className="text-xs text-muted-foreground"
        onClick={() => board.refresh()}
      >
        Actualizar dedicatorias
      </button>
    );
  const printable = order.status !== "PENDIENTE";
  const locked = busy || active(entry?.state ?? null);
  const repeat =
    entry && ["sent", "confirmed", "unknown"].includes(entry.state ?? "");
  async function send(revision: string, job: string | null) {
    wait(true);
    try {
      const error = await printDedication(order.id, revision, job);
      if (error) toast.error(error);
      else toast.success("Dedicatoria en cola");
    } catch {
      toast.error("Comprueba la cola antes de repetir la impresión.");
    } finally {
      await board.refresh();
      wait(false);
    }
  }
  return (
    <>
      {entry ? (
        <div className="space-y-1 rounded-lg bg-muted/60 p-2">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-medium" role="status">
              {labels[entry.state ?? ""] ?? "Dedicatoria pendiente"}
            </span>
            <Button
              size="icon"
              variant="ghost"
              type="button"
              aria-label="Editar dedicatoria"
              disabled={locked}
              onClick={() => open({ entry })}
            >
              <Pencil />
            </Button>
          </div>
          <Button
            className="w-full whitespace-normal"
            type="button"
            variant="outline"
            disabled={locked || !printable}
            onClick={() => {
              if (
                !repeat ||
                window.confirm(
                  "Comprueba el papel. ¿Enviar otra copia de la dedicatoria?",
                )
              )
                void send(entry.revision, entry.job);
            }}
          >
            <Printer />
            {!printable
              ? "Confirma el pedido para imprimir"
              : repeat
                ? "Reimprimir dedicatoria"
                : "Imprimir dedicatoria"}
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="w-full text-muted-foreground"
          onClick={() => open({})}
        >
          <MailPlus />
          Agregar dedicatoria
        </Button>
      )}
      {editor && (
        <DedicationEditor
          key={editor.entry?.revision ?? "new"}
          initial={editor.entry?.content ?? null}
          title={"Pedido #" + order.order_number}
          canPrint={printable}
          onClose={() => open(null)}
          onSave={async (value, print) => {
            const prev = editor.entry;
            let revision = prev?.revision;
            if (
              !prev ||
              !value ||
              (Object.keys(value) as (keyof typeof value)[]).some(
                (key) => value[key] !== prev.content[key],
              )
            ) {
              const result = await saveDedication(
                order.id,
                revision ?? null,
                value,
              );
              if (result.error) {
                toast.error(result.error);
                await board.refresh();
                return false;
              }
              revision = result.revision ?? undefined;
              toast.success(
                value ? "Dedicatoria guardada" : "Dedicatoria eliminada",
              );
            } else if (
              print &&
              repeat &&
              !window.confirm("¿Enviar otra copia de la dedicatoria?")
            )
              return false;
            if (print && revision) await send(revision, prev?.job ?? null);
            else await board.refresh();
            return true;
          }}
        />
      )}
    </>
  );
}
