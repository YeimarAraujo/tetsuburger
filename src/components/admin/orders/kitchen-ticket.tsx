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

type Mode = "Cocina" | "Despacho" | "Comanda" | "Cliente";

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
const PAD = 13;
const MAX = W - PAD * 2;

const LOGO_SRC = "/images/g1.webp";
// https://tetsuburger.vercel.app/#menu · nivel Q, 6 px por módulo y margen de 4 módulos.
const MENU_QR_SRC = "/images/qr-menu-tetsu.png";
const MENU_QR_SIZE = 246;
function loadMenuQR() {
  return new Promise<HTMLImageElement | undefined>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(undefined);
    img.src = MENU_QR_SRC;
  });
}
// g1 tiene el personaje blanco sobre naranja. Imprimir solo el personaje.
const LOGO_THRESHOLD = 170;
let logoPromise: Promise<HTMLImageElement | undefined> | null = null;

export function loadLogo() {
  logoPromise ??= new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      logoPromise = null;
      resolve(undefined);
    };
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
  mode: Mode,
  changes: string[],
  courier?: string,
  logo?: HTMLImageElement,
  menuQR?: HTMLImageElement,
) {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas");
  const lines: Line[] = [];
  const client = mode === "Cliente";

  function add(
    text: string,
    size = 22,
    opts: { right?: string; invert?: boolean; center?: boolean } = {},
  ) {
    if (!ctx) return;
    ctx.font = "bold " + size + "px Arial";
    const rightW = opts.right ? ctx.measureText(opts.right).width + 12 : 0;
    if (opts.right && rightW > MAX * 0.65) {
      add(text, size);
      add(opts.right, size, { center: true });
      return;
    }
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
  add((client ? "PEDIDO " : "COMANDA ") + num, 28, { center: true });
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
  const transfer = order.payment_method === "TRANSFERENCIA";
  const mixed = order.payment_method === "MIXTO";
  add(paymentLabel(order.payment_method).toUpperCase(), client ? 30 : transfer ? 36 : 44,
    { invert: true, center: true });
  const cash = cashToCollect(order);
  const bank = Number(order.transfer_amount);
  const invalidSplit = mixed && (order.cash_amount == null || order.transfer_amount == null ||
    cash < 0 || bank < 0 || !(Math.abs(cash + bank - Number(order.total)) <= 0.01));
  if (invalidSplit) {
    add("Distribución del pago por confirmar", 18);
  } else if (mixed) {
    add("Efectivo", 24, { right: formatCOP(Number(order.cash_amount ?? 0)) });
    add("Transferencia", 24, {
      right: formatCOP(Number(order.transfer_amount ?? 0)),
    });
  }
  if ((mixed || order.payment_method === "EFECTIVO") && order.status !== "ENTREGADO") {
    if (isDelivery && order.delivery_fee_pending)
      add("Cobro por confirmar", 21, { center: true });
    else if (!invalidSplit && Number.isFinite(cash) && cash > 0)
      add("COBRAR " + formatCOP(cash), 28, { center: true });
  }

  /* ── Cliente / entrega ── */
  function recipient() {
    divider();
    add(order.customer_name, 24);
    const phone = order.customer_phone?.replace(/\D/g, "");
    if (!client) add(order.customer_phone || "Sin teléfono", 21);
    else if (phone?.length >= 7) add("Tel. •••• " + phone.slice(-4), 21);
    if (isDelivery) {
      const [address, neighborhood] = (order.customer_address ?? "").split(/,\s*barrio\s*:\s*/i);
      add(address.trim() || "Dirección por confirmar", 22);
      if (neighborhood?.trim()) add("Barrio: " + neighborhood.trim(), 21);
      if (!client || courier) add("Domiciliario: " + (courier || "Por asignar"), 18);
    }
  }
  if (mode !== "Cocina") recipient();
  divider();

  /* ── Productos con precio ── */
  if (client) add("Detalle del pedido", 20, { right: "COP" });
  for (const item of order.items ?? []) {
    const lineTotal = item.is_gift ? 0 : lineUnitValue(item) * item.quantity;
    add(
      item.quantity + " x " + item.product_name + (item.is_gift ? " (regalo)" : ""),
      20,
      { right: item.is_gift ? "Regalo" : formatCOP(lineTotal) },
    );
    if (client && !item.is_gift && item.quantity > 1)
      add("Valor unitario " + formatCOP(lineUnitValue(item)), 17);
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

  if (mode === "Cocina") recipient();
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
    add(adj > 0 ? "Descuento" : "Recargo", 22, { right: (adj > 0 ? "- " : "+ ") + formatCOP(Math.abs(adj)) });
  add(isDelivery && order.delivery_fee_pending ? "PROVISIONAL" : "TOTAL", 27, { right: formatCOP(Number(order.total)) });

  add(" ", 12);
  if (client) {
    add("¡Gracias por elegir Tetsu Burger!", 19, { center: true });
    divider();
    add("Resumen informativo del pedido. No acredita el pago ni sustituye la factura de venta o el documento equivalente.", 15, { center: true });
    add("Estatuto Tributario, arts. 615 y 616-1.", 14, { center: true });
    add("Decreto 1625 de 2016, art. 1.6.1.4.11.", 14, { center: true });
    divider();
    add("¿Otro pedido?", 23, { center: true });
    add(menuQR ? "Escanea para ver el menú" : "Visita nuestro menú", 19, { center: true });
    add("tetsuburger.vercel.app", 17, { center: true });
  } else add("Comanda interna · No es factura", 18, { center: true });

  /* ── Dibujo ── */
  // Logo arriba, centrado (máx. 160 × 150 px, proporción original).
  const scale = logo ? Math.min(160 / logo.naturalWidth, 150 / logo.naturalHeight) : 0;
  const logoW = logo ? Math.round(logo.naturalWidth * scale) : 0;
  const logoH = logo ? Math.round(logo.naturalHeight * scale) : 0;
  const logoSpace = logo ? logoH + 10 : 0;

  const qrSpace = client && menuQR ? MENU_QR_SIZE : 0;
  const height = lines.reduce((n, l) => n + l.size + 9, 30) + logoSpace + qrSpace;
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
        const v = lum >= LOGO_THRESHOLD ? 0 : 255;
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

  if (client && menuQR) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(menuQR, (W - MENU_QR_SIZE) / 2, y, MENU_QR_SIZE, MENU_QR_SIZE);
  }
  const raw = atob(canvas.toDataURL("image/png").split(",")[1]);
  if (!raw) throw new Error("PNG");
  return new File(
    [Uint8Array.from(raw, (c) => c.charCodeAt(0))],
    (client ? "Pedido-cliente-" : "Comanda-") + (order.origin === "PRUEBA" ? order.id : order.order_number) + ".png",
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
  async function open(mode: "Comanda" | "Cliente") {
    setBusy(true);
    try {
      const [logo, menuQR] = await Promise.all([
        loadLogo(), mode === "Cliente" ? loadMenuQR() : undefined,
      ]);
      if (mode === "Cliente" && !menuQR) toast.warning("No se pudo cargar el QR. Se imprimirá la dirección web.");
      if (!logo) toast.warning("No se pudo cargar el logo. Revisa la vista previa.");
      if (order.origin === "PRUEBA") {
        const image = ticket(order, mode, practiceChanges ?? [], courier, logo, menuQR);
        setPreview({ image, url: URL.createObjectURL(image) });
        return;
      }
      const info = await getOrderConsumptionBreakdown(order.id);
      if (!info.items) throw Error();
      const image = ticket(
        order,
        mode,
        info.items
          .filter((x) => x.overrideQty !== null && (mode !== "Cliente" || x.overrideQty === 0))
          .map((x) =>
            x.overrideQty === 0
              ? "Sin " + x.name
              : x.name + " · " + x.overrideQty + " " + x.unit + " en total",
          ),
        courier,
        logo,
        menuQR,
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
        onClick={() => void open("Comanda")}
      >
        <Printer className="size-4" />
        {busy ? "…" : "Comanda"}
      </Button>
      <Button type="button" variant="outline" className="flex-1" disabled={busy}
        onClick={() => void open("Cliente")} aria-label="Comanda para el cliente">
        Copia cliente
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
