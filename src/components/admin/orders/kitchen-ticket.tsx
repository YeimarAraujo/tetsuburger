"use client";

import { Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { addonLabel } from "@/lib/addons";
import { formatOrderNumber } from "@/lib/format";
import type { BoardOrder } from "./orders-board";

import { useState, useEffect, useRef } from "react";
import { getOrderConsumptionBreakdown } from "@/features/orders/consumption-actions";
type Mode = "Cocina" | "Despacho";
export function ticket(
  order: BoardOrder,
  mode: Mode,
  changes: string[],
  courier?: string,
) {
  const canvas = document.createElement("canvas");
  canvas.width = 384;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas");
  const lines: { text: string; size: number }[] = [];
  function add(text: string, size = 22) {
    if (!ctx) return;
    ctx.font = "bold " + size + "px Arial";
    let line = "";
    for (const word of text.trim().split(/\s+/)) {
      if (line && ctx.measureText(line + " " + word).width > 358) {
        lines.push({ text: line, size });
        line = "";
      }
      if (line) line += " ";
      for (const ch of word) {
        if (ctx.measureText(line + ch).width > 358) {
          lines.push({ text: line, size });
          line = "";
        }
        line += ch;
      }
    }
    lines.push({ text: line, size });
  }
  if (order.origin === "PRUEBA") add("PRUEBA · NO PREPARAR", 28);
  add("TETSU BURGER", 28);
  add(
    mode.toUpperCase() +
      " " +
      (order.origin === "PRUEBA"
        ? order.id
        : formatOrderNumber(order.order_number)),
    32,
  );
  add(
    (order.delivery_type === "DOMICILIO"
      ? "Domicilio"
      : order.delivery_type === "LOCAL"
        ? "Local"
        : "Recogida") +
      " · " +
      new Date(order.created_at).toLocaleString("es-CO", {
        timeZone: "America/Bogota",
        dateStyle: "short",
        timeStyle: "short",
      }),
    19,
  );
  const contact = () => {
    add(order.customer_name, 28);
    add(order.customer_phone || "Sin teléfono", 26);
    if (order.delivery_type === "DOMICILIO") {
      add(order.customer_address || "Falta dirección", 24);
      add("Domi: " + (courier || "Por asignar"));
    }
  };
  if (mode === "Despacho") contact();
  for (const item of order.items ?? []) {
    add("________________________", 20);
    add(
      item.quantity +
        " x " +
        item.product_name +
        (item.is_gift ? " (regalo)" : ""),
      26,
    );
    for (const a of item.order_item_addons ?? [])
      add(
        "+ " +
          addonLabel({
            id: a.addon_id ?? a.addon_name,
            name: a.addon_name,
            price: a.addon_price,
            quantity: a.quantity,
            target: a.target as "EACH" | "HAMBURGUESA" | "PERRO" | undefined,
          }),
      );
  }
  if (changes.length) {
    add("AJUSTES DEL PEDIDO");
    changes.forEach((x) => add(x));
  }
  if (order.notes) {
    add("________________________", 20);
    add("NOTA: " + order.notes);
  }
  add(" ", 15);
  if (mode === "Cocina") contact();
  add("Comanda interna · No es factura", 18);
  const height = lines.reduce((n, l) => n + l.size + 9, 30);
  if (height > 16000) throw new Error("Comanda demasiado larga");
  canvas.height = height;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 384, height);
  ctx.fillStyle = "black";
  let y = 12;
  for (const line of lines) {
    ctx.font = "bold " + line.size + "px Arial";
    ctx.fillText(line.text, 12, y + line.size);
    y += line.size + 9;
  }
  const raw = atob(canvas.toDataURL("image/png").split(",")[1]);
  if (!raw) throw new Error("PNG");
  return new File(
    [Uint8Array.from(raw, (c) => c.charCodeAt(0))],
    mode +
      "-" +
      (order.origin === "PRUEBA" ? order.id : order.order_number) +
      ".png",
    { type: "image/png" },
  );
}

export function KitchenTicket({
  order,
  practiceChanges,
  courier,
}: {
  order: BoardOrder;
  practiceChanges?: string[];
  courier?: string;
}) {
  const [preview, setPreview] = useState<{ image: File; url: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (preview) {
      dialog.current?.showModal();
      return () => URL.revokeObjectURL(preview.url);
    }
  }, [preview]);
  if (
    ![
      "CONFIRMADO",
      "EN_PREPARACION",
      "LISTO",
      "EN_CAMINO",
      "ENTREGADO",
    ].includes(order.status) ||
    !order.items?.length
  )
    return null;
  async function open(mode: Mode) {
    setBusy(true);
    try {
      if (order.origin === "PRUEBA") {
        const image = ticket(order, mode, practiceChanges ?? [], courier);
        setPreview({ image, url: URL.createObjectURL(image) });
        return;
      }
      const info = await getOrderConsumptionBreakdown(order.id);
      if (!info.items) throw Error();
      const image = ticket(
        order,
        mode,
        info.items
          .filter((x) => x.overrideQty !== null)
          .map((x) =>
            x.overrideQty === 0
              ? "Sin " + x.name
              : x.name + " · " + x.overrideQty + " " + x.unit + " en total",
          ),
        courier,
      );
      setPreview({ image, url: URL.createObjectURL(image) });
    } catch {
      toast.error("No se pudo generar la comanda completa. Vuelve a intentar.");
    } finally {
      setBusy(false);
    }
  }
  async function share() {
    if (!preview) return;
    const { image, url } = preview;
    if (navigator.canShare?.({ files: [image] })) {
      try {
        await navigator.share({ files: [image] });
        return;
      } catch (e) {
        if (e instanceof Error && e.name === "AbortError") return;
      }
    }
    const link = document.createElement("a");
    link.href = url;
    link.download = image.name;
    link.click();
  }
  function print() {
    if (!preview) return;
    const win = window.open("", "_blank");
    if (!win) return toast.error("Permite ventanas emergentes para imprimir.");
    const style = win.document.createElement("style");
    style.textContent =
      "@page{margin:0} body{margin:0} img{width:48mm;max-width:100%;display:block;margin:auto}";
    win.document.head.append(style);
    const img = win.document.createElement("img");
    img.onload = () => win.print();
    img.src = preview.url;
    win.document.body.append(img);
  }
  return (
    <div className="flex flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>
      {(["Cocina", "Despacho"] as const).map((m) => (
        <Button
          key={m}
          type="button"
          className="flex-1"
          disabled={busy}
          onClick={() => open(m)}
        >
          <Printer className="size-4" />
          {busy ? "…" : m}
        </Button>
      ))}
      <dialog
        ref={dialog}
        aria-label="Vista previa de comanda"
        className="m-auto max-h-[85dvh] w-96 max-w-[96vw] rounded-2xl backdrop:bg-black/50"
        onClose={() => setPreview(null)}
      >
        <div className="sticky top-0 flex flex-wrap gap-2 bg-background p-2">
          <Button size="sm" type="button" onClick={print}>
            Imprimir
          </Button>
          <Button size="sm" type="button" onClick={share}>
            Compartir PNG
          </Button>
          <Button
            size="sm"
            type="button"
            variant="outline"
            onClick={() => dialog.current?.close()}
          >
            Cerrar
          </Button>
        </div>
        {preview && (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="w-full" src={preview.url} alt={preview.image.name} />
        )}
      </dialog>
    </div>
  );
}
