"use client";

import { Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { addonLabel } from "@/lib/addons";
import { formatCOP, formatOrderNumber } from "@/lib/format";
import { lineUnitValue } from "@/lib/order-edit";
import { paymentLabel } from "@/lib/payments";
import type { BoardOrder } from "./orders-board";

import { useState, useEffect, useRef } from "react";
import { getOrderConsumptionBreakdown } from "@/features/orders/consumption-actions";

// Se conserva "Cocina"/"Despacho" para no romper otros usos (modo práctica),
// pero ahora hay UNA sola comanda: el parámetro ya no cambia el contenido.
type Mode = "Cocina" | "Despacho" | "Comanda";

type Line = {
  text: string;
  size: number;
  right?: string; // precio alineado a la derecha
  invert?: boolean; // texto blanco sobre franja negra
  center?: boolean;
};

// Ancho del papel de tu impresora térmica: 58 o 80 (mm). Cámbialo aquí.
const PAPER_MM = 58 as 58 | 80;
const W = PAPER_MM === 80 ? 576 : 384; // píxeles a 203 dpi (área imprimible)
const PRINT_MM = PAPER_MM === 80 ? 72 : 48; // área imprimible en mm
const PAD = 12;
const MAX = W - PAD * 2;

// Cambia a true cuando el logo ya esté arreglado para que vuelva a salir en la comanda.
const SHOW_LOGO = false;

const LOGO_SRC = "/images/g1.webp";
// 0–255: sube el número para que salga MÁS negro, bájalo para que salga más claro.
const LOGO_THRESHOLD = 170;
let logoPromise: Promise<HTMLImageElement | undefined> | null = null;

/** Carga el logo una sola vez. Si falla o está desactivado, la comanda sale sin logo. */
export function loadLogo() {
  if (!SHOW_LOGO) return Promise.resolve(undefined);
  logoPromise ??= new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(undefined);
    img.src = LOGO_SRC;
  });
  return logoPromise;
}
function cashToCollect(order: BoardOrder) {
  if (order.payment_method === "TRANSFERENCIA") return 0;
  if (order.payment_method === "MIXTO") return Number(order.cash_amount ?? 0);
  return Number(order.total);
}

export function ticket(
  order: BoardOrder,
  _mode: Mode,
  changes: string[],
  courier?: string,
  logo?: HTMLImageElement,
) {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas");
  const lines: Line[] = [];

  function add(
    text: string,
    size = 22,
    opts: { right?: string; invert?: boolean; center?: boolean } = {},
  ) {
    if (!ctx) return;
    ctx.font = "bold " + size + "px Arial";
    const rightW = opts.right ? ctx.measureText(opts.right).width + 12 : 0;
    const max = MAX - rightW;
    const pieces: string[] = [];
    let line = "";
    for (const word of text.trim().split(/\s+/)) {
      if (line && ctx.measureText(line + " " + word).width > max) {
        pieces.push(line);
        line = "";
      }
      if (line) line += " ";
      for (const ch of word) {
        if (ctx.measureText(line + ch).width > max) {
          pieces.push(line);
          line = "";
        }
        line += ch;
      }
    }
    pieces.push(line);
    pieces.forEach((p, i) =>
      lines.push({
        text: p,
        size,
        invert: opts.invert,
        center: opts.center,
        // el precio va en la última línea del producto
        right: i === pieces.length - 1 ? opts.right : undefined,
      }),
    );
  }
  const divider = () => add("________________________", 20);

  const isDelivery = order.delivery_type === "DOMICILIO";
  const isPickup = order.delivery_type === "RECOGIDA";
  const num = order.origin === "PRUEBA" ? order.id : formatOrderNumber(order.order_number);

  /* ── Encabezado ── */
  if (order.origin === "PRUEBA") add("PRUEBA · NO PREPARAR", 28);
  add("TETSU BURGER", 28, { center: true });
  add("COMANDA " + num, 28, { center: true });
  if (isPickup) add("RECOGER EN EL LOCAL", 18, { center: true, invert: true });
  if (order.status === "PENDIENTE") add("PENDIENTE DE CONFIRMACIÓN", 22, { center: true });
  add(
    (isPickup ? "" : isDelivery ? "Domicilio · " : "Local · ") +
    new Date(order.created_at).toLocaleString("es-CO", {
      timeZone: "America/Bogota",
      dateStyle: "short",
      timeStyle: "short",
    }),
    19,
    { center: true },
  );

  add(" ", 8);
  // Transferencia: pequeña y normal. Efectivo y mixto: grande en franja negra.
  if (order.payment_method === "TRANSFERENCIA")
    add("Pago: " + paymentLabel(order.payment_method), 20, { center: true });
  else
    add(paymentLabel(order.payment_method).toUpperCase(), 44, {
      invert: true,
      center: true,
    });
  if (order.payment_method === "MIXTO") {
    add("Efectivo", 24, { right: formatCOP(Number(order.cash_amount ?? 0)) });
    add("Transferencia", 24, {
      right: formatCOP(Number(order.transfer_amount ?? 0)),
    });
  }
  const cash = cashToCollect(order);
  // Transferencia: sin línea de cobro, solo se muestra el medio de pago.
  if (cash > 0)
    add("COBRAR EFECTIVO: " + formatCOP(cash), 28, { center: true });

  /* ── Cliente / entrega ── */
  divider();
  add(order.customer_name, 18);
  add(order.customer_phone || "Sin teléfono", 18);
  if (isDelivery) {
    add(order.customer_address || "Falta dirección", 18);
    add("Domiciliario: " + (courier || "Por asignar"), 18);
  }
  divider();

  /* ── Productos con precio ── */
  for (const item of order.items ?? []) {
    const lineTotal = item.is_gift ? 0 : lineUnitValue(item) * item.quantity;
    add(
      item.quantity + " x " + item.product_name + (item.is_gift ? " (regalo)" : ""),
      20,
      { right: item.is_gift ? "Regalo" : formatCOP(lineTotal) },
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
        20,
      );
  }

  /* ── Ajustes de insumos (sin tomate, etc.) ── */
  if (changes.length) {
    divider();
    add("AJUSTES DEL PEDIDO");
    changes.forEach((x) => add(x));
  }
  if (order.notes) {
    divider();
    add("NOTA: " + order.notes);
  }

  /* ── Totales ── */
  divider();
  add("Subtotal", 22, { right: formatCOP(Number(order.subtotal)) });
  if (isDelivery)
    add("Domicilio", 22, {
      right:
        Number(order.delivery_fee) > 0
          ? formatCOP(Number(order.delivery_fee))
          : order.delivery_fee_pending
            ? "Por definir"
            : "Gratis",
    });
  const adj = Number(order.final_adjustment ?? 0);
  if (adj !== 0)
    add("Ajuste", 22, { right: (adj > 0 ? "- " : "+ ") + formatCOP(Math.abs(adj)) });
  add("TOTAL", 30, { right: formatCOP(Number(order.total)) });

  add(" ", 12);
  add("Comanda interna · No es factura", 18, { center: true });

  /* ── Dibujo ── */
  // Logo arriba, centrado (máx. 160 × 150 px, proporción original).
  const scale = logo ? Math.min(160 / logo.naturalWidth, 150 / logo.naturalHeight) : 0;
  const logoW = logo ? Math.round(logo.naturalWidth * scale) : 0;
  const logoH = logo ? Math.round(logo.naturalHeight * scale) : 0;
  const logoSpace = logo ? logoH + 10 : 0;

  const height = lines.reduce((n, l) => n + l.size + 9, 30) + logoSpace;
  if (height > 16000) throw new Error("Comanda demasiado larga");
  canvas.height = height;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, W, height);
  let y = 12;
  if (logo) {
    // Logo en negro puro (sin grises), ideal para impresora térmica.
    const tmp = document.createElement("canvas");
    tmp.width = logoW;
    tmp.height = logoH;
    const t = tmp.getContext("2d", { willReadFrequently: true });
    if (t) {
      t.fillStyle = "white";
      t.fillRect(0, 0, logoW, logoH);
      t.drawImage(logo, 0, 0, logoW, logoH); // el fondo transparente queda blanco
      const img = t.getImageData(0, 0, logoW, logoH);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        const v = lum < LOGO_THRESHOLD ? 0 : 255; // oscuro → negro, claro → blanco
        d[i] = d[i + 1] = d[i + 2] = v;
        d[i + 3] = 255;
      }
      t.putImageData(img, 0, 0);
      ctx.drawImage(tmp, (W - logoW) / 2, y);
    }
    y += logoSpace;
  }
  for (const l of lines) {
    ctx.font = "bold " + l.size + "px Arial";
    if (l.invert) {
      ctx.fillStyle = "black";
      ctx.fillRect(0, y - 2, W, l.size + 12);
      ctx.fillStyle = "white";
    } else ctx.fillStyle = "black";
    if (l.center) {
      ctx.textAlign = "center";
      ctx.fillText(l.text, W / 2, y + l.size);
    } else {
      ctx.textAlign = "left";
      ctx.fillText(l.text, PAD, y + l.size);
    }
    if (l.right) {
      ctx.textAlign = "right";
      ctx.fillText(l.right, W - PAD, y + l.size);
    }
    y += l.size + 9;
  }
  ctx.textAlign = "left";

  const raw = atob(canvas.toDataURL("image/png").split(",")[1]);
  if (!raw) throw new Error("PNG");
  return new File(
    [Uint8Array.from(raw, (c) => c.charCodeAt(0))],
    "Comanda-" + (order.origin === "PRUEBA" ? order.id : order.order_number) + ".png",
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
      "PENDIENTE",
      "CONFIRMADO",
      "EN_PREPARACION",
      "LISTO",
      "EN_CAMINO",
      "ENTREGADO",
    ].includes(order.status) ||
    !order.items?.length
  )
    return null;
  async function open() {
    setBusy(true);
    try {
      const logo = await loadLogo();
      if (order.origin === "PRUEBA") {
        const image = ticket(order, "Comanda", practiceChanges ?? [], courier, logo);
        setPreview({ image, url: URL.createObjectURL(image) });
        return;
      }
      const info = await getOrderConsumptionBreakdown(order.id);
      if (!info.items) throw Error();
      const image = ticket(
        order,
        "Comanda",
        info.items
          .filter((x) => x.overrideQty !== null)
          .map((x) =>
            x.overrideQty === 0
              ? "Sin " + x.name
              : x.name + " · " + x.overrideQty + " " + x.unit + " en total",
          ),
        courier,
        logo,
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
      "@page{size:" + PAPER_MM + "mm auto;margin:0} " +
      "html,body{margin:0;padding:0;width:" + PAPER_MM + "mm} " +
      "img{width:" + PRINT_MM + "mm;display:block;margin:0 auto}";
    win.document.head.append(style);
    const img = win.document.createElement("img");
    img.onload = () => win.print();
    img.src = preview.url;
    win.document.body.append(img);
  }
  return (
    <div className="flex flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>
      <Button
        type="button"
        className="flex-1"
        disabled={busy}
        onClick={() => void open()}
      >
        <Printer className="size-4" />
        {busy ? "…" : "Comanda"}
      </Button>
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
