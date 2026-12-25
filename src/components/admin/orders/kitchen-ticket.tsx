"use client";

import { Printer, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { customerTicketLines, kitchenTicketLines, type TicketLine, type TicketMode } from "@/features/orders/kitchen-ticket-lines";
import type { BoardOrder } from "./orders-board";

import { useState, useEffect, useRef } from "react";
import { enqueueKitchenPrint, kitchenPrintStatus } from "@/features/orders/print-actions";
import { LocalPracticePrint } from "./local-practice-print";
import { getOrderConsumptionBreakdown } from "@/features/orders/consumption-actions";

type Mode = TicketMode;

// Ancho del papel de tu impresora térmica: 58 o 80 (mm). Cámbialo aquí.
const PAPER_MM = 58 as 58 | 80;
const W = PAPER_MM === 80 ? 576 : 384; // píxeles a 203 dpi (área imprimible)
const PRINT_MM = PAPER_MM === 80 ? 72 : 48; // área imprimible en mm
const PAD = 13;
const MAX = W - PAD * 2;

const LOGO_SRC = "/images/g1.webp";
// https://tetsuburger.vercel.app/#menu · nivel Q, 6 px por módulo y margen de 4 módulos.
const MENU_QR_SRC = "/images/qr-menu-tetsu.png";
const MENU_QR_SIZE = 287;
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
  const lines: TicketLine[] = [];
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
  for (const line of (client ? customerTicketLines(order, changes, courier, Boolean(menuQR)) : kitchenTicketLines(order, changes, courier, mode))) {
    add(line.text, line.size, line);
  }

  /* ── Dibujo ── */
  // Logo arriba, centrado (máx. 160 × 150 px, proporción original).
  const scale = logo ? Math.min((client ? 152 : 160) / logo.naturalWidth, (client ? 140 : 150) / logo.naturalHeight) : 0;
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
    ctx.drawImage(menuQR, Math.floor((W - MENU_QR_SIZE) / 2), y, MENU_QR_SIZE, MENU_QR_SIZE);
  }
  const raw = atob(canvas.toDataURL("image/png").split(",")[1]);
  if (!raw) throw new Error("PNG");
  return new File(
    [Uint8Array.from(raw, (c) => c.charCodeAt(0))],
    (client ? "Pedido-cliente-" : "Comanda-") + (order.origin === "PRUEBA" ? order.id : order.order_number) + ".png",
    { type: "image/png" },
  );
}

const labels: Record<string,string> = {
    queued: "En cola", dispatching: "Enviando a impresora", sent: "Enviada · verificar papel",
    confirmed: "Impresión confirmada", failed: "No enviada", unknown: "Resultado incierto · verificar papel",
    cancelled: "Cancelada",
};

type PrintJob = { id: string; status: string };

export function TicketPreviewControls({
  mode, order, practiceJobId, cloudAllowed, cloudBusy, cloudJob,
  onSend, onRefresh, onShare, onBrowserPrint, onClose,
}: {
  mode: "Comanda" | "Cliente";
  order: BoardOrder;
  practiceJobId?: string;
  cloudAllowed: boolean;
  cloudBusy: boolean;
  cloudJob: PrintJob | null;
  onSend: (copyOf?: string) => void;
  onRefresh: () => void;
  onShare: () => void;
  onBrowserPrint: () => void;
  onClose: () => void;
}) {
  const shareButton = <Button size="sm" type="button" variant="outline" className="flex-1" onClick={onShare}>Compartir PNG</Button>;
  return (
    <div className="sticky top-0 z-10 space-y-2 border-b bg-background p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{mode === "Cliente" ? "Copia cliente" : "Comanda interna"}</p>
        <Button size="icon" type="button" variant="ghost" aria-label="Cerrar vista previa" title="Cerrar" onClick={onClose}>
          <X className="size-5" aria-hidden="true" />
        </Button>
      </div>
      {mode === "Cliente" && process.env.NODE_ENV === "development" ? (
        <LocalPracticePrint order={order} jobId={practiceJobId}>{shareButton}</LocalPracticePrint>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {mode === "Cliente" ? (
              <Button size="sm" type="button" className="flex-1" disabled={!cloudAllowed || cloudBusy}
                onClick={() => cloudJob ? onRefresh() : onSend()}>
                {cloudBusy ? "Consultando…" : cloudJob ? "Consultar estado" : "Imprimir"}
              </Button>
            ) : (
              <Button size="sm" type="button" className="flex-1" onClick={onBrowserPrint}>Imprimir desde navegador</Button>
            )}
            {shareButton}
          </div>
          {mode === "Cliente" && (
            cloudAllowed ? (
              <>
                <p className="text-xs text-muted-foreground" role="status">
                  Tetsu Print · {cloudBusy ? "Consultando…" : cloudJob ? labels[cloudJob.status] ?? "Estado desconocido" : "Sin trabajo registrado"}
                </p>
                {cloudJob && !["queued","dispatching"].includes(cloudJob.status) && (
                  <Button size="sm" type="button" variant="outline" disabled={cloudBusy} onClick={() => onSend(cloudJob.id)}>
                    Reimprimir copia
                  </Button>
                )}
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                {order.origin === "PRUEBA" ? "Ensayo físico disponible desde la web local." : "Impresión disponible al confirmar el pedido."}
              </p>
            )
          )}
        </>
      )}
    </div>
  );
}

export function KitchenTicket({
  order,
  practiceChanges,
  practiceJobId,
  courier,
}: {
  order: BoardOrder;
  practiceChanges?: string[];
  practiceJobId?: string;
  courier?: string;
}) {
  const [preview, setPreview] = useState<{ image: File; url: string; mode: "Comanda" | "Cliente" } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [cloudJob, setCloudJob] = useState<{id: string; status: string} | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const cloudLock = useRef(false);
  const requestRef = useRef<{copyOf: string | null; id: string} | null>(null);
  const cloudAllowed = process.env.NODE_ENV !== "development" && order.origin !== "PRUEBA" && order.status !== "PENDIENTE";
  async function refreshPrint() {
    if (!cloudAllowed || cloudLock.current) return;
    cloudLock.current=true;
    setCloudBusy(true);
    try {
      const r=await kitchenPrintStatus(order.id);
      if (r.error) toast.error(r.error);
      else setCloudJob(r.job ?? null);
    } catch { toast.error("No fue posible consultar la cola."); }
    finally { cloudLock.current=false; setCloudBusy(false); }
  }
  async function sendCloud(copyOf: string | null = null) {
    if (!cloudAllowed || preview?.mode !== "Cliente" || cloudLock.current) return;
    if (copyOf && !window.confirm("Verifica el papel. Se solicitará otra copia del cliente. ¿Continuar?")) return;
    cloudLock.current=true;
    setCloudBusy(true);
    try {
      // Reutilizar la clave si se perdió la respuesta de una solicitud.
      if (!requestRef.current || requestRef.current.copyOf!==copyOf)
        requestRef.current={copyOf,id:crypto.randomUUID()};
      const r=await enqueueKitchenPrint({orderId:order.id,requestId:requestRef.current.id,copyOf});
      if (r.error || !r.job) toast.error(r.error ?? "No fue posible enviar.");
      else {
        requestRef.current=null;
        setCloudJob(r.job);
        toast.success(labels[r.job.status] ?? "Solicitud registrada");
      }
    } catch { toast.error("Respuesta no recibida. Intenta de nuevo sin crear otra copia."); }
    finally { cloudLock.current=false; setCloudBusy(false); }
  }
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
      // No descartar la idempotencia de una solicitud si se perdió su respuesta.
      setCloudJob(null);
      const [logo, menuQR] = await Promise.all([
        loadLogo(), mode === "Cliente" ? loadMenuQR() : undefined,
      ]);
      if (mode === "Cliente" && !menuQR) toast.warning("No se pudo cargar el QR. Se imprimirá la dirección web.");
      if (!logo) toast.warning("No se pudo cargar el logo. Revisa la vista previa.");
      if (order.origin === "PRUEBA") {
        const image = ticket(order, mode, practiceChanges ?? [], courier, logo, menuQR);
        setPreview({ image, url: URL.createObjectURL(image), mode });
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
      setPreview({ image, url: URL.createObjectURL(image), mode });
      if (mode === "Cliente" && cloudAllowed) void refreshPrint();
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
    if (preview.mode === "Cliente" && cloudAllowed && !window.confirm("La impresión desde el navegador no se registra en Tetsu Print y puede duplicar la copia del cliente. ¿Continuar?")) return;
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
      <Button type="button" className="flex-1" disabled={busy}
        onClick={() => void open("Cliente")} aria-label="Comanda para el cliente">
        <Printer className="size-4" />
        {busy ? "…" : "Copia cliente"}
      </Button>
      <Button type="button" variant="outline" className="flex-1" disabled={busy}
        onClick={() => void open("Comanda")}>
        Comanda interna
      </Button>
      <dialog
        ref={dialog}
        aria-label="Vista previa de comanda"
        className="m-auto max-h-[85dvh] w-96 max-w-[96vw] rounded-2xl backdrop:bg-black/50"
        onClose={() => setPreview(null)}
      >
        {preview && (
          <TicketPreviewControls mode={preview.mode} order={order} practiceJobId={practiceJobId}
            cloudAllowed={cloudAllowed} cloudBusy={cloudBusy} cloudJob={cloudJob}
            onSend={(copyOf) => void sendCloud(copyOf)} onRefresh={() => void refreshPrint()}
            onShare={() => void share()} onBrowserPrint={print}
            onClose={() => dialog.current?.close()} />
        )}
        {preview && (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="w-full" src={preview.url} alt={preview.image.name} />
        )}
      </dialog>
    </div>
  );
}

