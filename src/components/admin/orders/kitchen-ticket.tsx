"use client";

import { Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { addonLabel } from "@/lib/addons";
import { formatOrderNumber } from "@/lib/format";
import type { BoardOrder } from "./orders-board";

function ticket(order: BoardOrder) {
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
  add("TETSU BURGER", 28);
  add("COCINA " + formatOrderNumber(order.order_number), 32);
  add(
    order.delivery_type +
      " · " +
      new Date(order.created_at).toLocaleString("es-CO", {
        timeZone: "America/Bogota",
        dateStyle: "short",
        timeStyle: "short",
      }),
    19,
  );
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
  if (order.notes) {
    add("________________________", 20);
    add("NOTA: " + order.notes);
  }
  add(" ", 15);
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
    "comanda-" + order.order_number + ".png",
    { type: "image/png" },
  );
}

export function KitchenTicket({ order }: { order: BoardOrder }) {
  if (
    !["CONFIRMADO", "EN_PREPARACION", "LISTO"].includes(order.status) ||
    !order.items?.length
  )
    return null;
  async function send() {
    try {
      const image = ticket(order);
      if (navigator.canShare?.({ files: [image] })) {
        try {
          await navigator.share({ files: [image] });
          return;
        } catch (error) {
          if (error instanceof Error && error.name === "AbortError") return;
        }
      }
      const url = URL.createObjectURL(image);
      const link = document.createElement("a");
      link.href = url;
      link.download = image.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      toast.success("Abre la imagen en la aplicación de la impresora.");
    } catch {
      toast.error("No se pudo generar la comanda. Revisa el pedido.");
    }
  }
  return (
    <Button className="w-full" variant="outline" onClick={send} type="button">
      <Printer className="size-4" />
      Compartir comanda PNG
    </Button>
  );
}
