"use client";

import { BarrioSelect } from "@/components/barrio-select";
import { direccionConBarrio, normalizar, obtenerBarrio } from "@/features/delivery/barrios";
import { resolverDomicilio } from "@/features/delivery/comunas";
import { useEffect, useRef, useState, useTransition, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Loader2,
  Banknote,
  CircleAlert,
  CircleCheck,
  Landmark,
  Truck,
  MapPin,
  Info,
  type LucideIcon,
} from "lucide-react";
import {
  ADDRESS_MIN,
  CHECKOUT_MESSAGES,
  fieldForServerError,
  validateCustomer,
  type FieldErrors,
} from "@/lib/checkout-validation";
import { toast } from "sonner";
import { track } from "@vercel/analytics";
import { cartSubtotal, useCart } from "@/store/cart";
import { placeOrder } from "@/features/orders/actions";
import { formatCOP } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { TrackView } from "@/components/public/track-view";
import { DeliveryPointMap, deliveryMapConfigured, type DeliveryPoint } from "@/components/delivery-point-map";
import { unlockedBenefits, type PublicPromotion } from "@/lib/promotions";
import {
  isTurnstileEnabled,
  TurnstileWidget,
} from "@/components/public/turnstile-widget";

type CheckoutZone = { id: string; name: string; mode: string; center: DeliveryPoint | null };
type CheckoutQuote = {
  quoteId: string;
  fee: number | null;
  expiresAt: string;
  breakdown: { timeSurcharge: number; zoneSurcharge: number } | null;
};

// Pendiente de habilitar en tienda junto con la validación del checkout y el guardado de pedidos web.
// import { DraftDedication } from "@/components/dedication-editor";
// import type { Dedication } from "@/features/orders/dedication";
export function CheckoutForm({
  dynamicPricing = false,
  promos = [],
}: {
  dynamicPricing?: boolean;
  promos?: PublicPromotion[];
}) {
  const router = useRouter();
  const items = useCart((s) => s.items);
  const attemptRef = useRef<{ signature: string; id: string } | null>(null);
  const clear = useCart((s) => s.clear);
  // El evento se registra una vez con el carrito con el que se llegó.
  const [initialCart] = useState(() => ({
    items: items.length,
    total: cartSubtotal(items),
  }));
  const [isPending, startTransition] = useTransition();
  // const [dedication, setDedication] = useState<Dedication | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"EFECTIVO" | "TRANSFERENCIA">("EFECTIVO");
  const [deliveryType, setDeliveryType] = useState<"DOMICILIO" | "RECOGIDA">("DOMICILIO");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [barrio, setBarrio] = useState("");
  const [address, setAddress] = useState("");
  const [zones, setZones] = useState<CheckoutZone[]>([]);
  const zoneId = zones.find((zone) => normalizar(zone.name) === normalizar(barrio))?.id ?? "";
  const [point, setPoint] = useState<DeliveryPoint | undefined>();
  const [showMap, setShowMap] = useState(false);
  const [locating, setLocating] = useState(false);
  const [quote, setQuote] = useState<CheckoutQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteMessage, setQuoteMessage] = useState("");
  const quoteRequest = useRef<AbortController | null>(null);
  const turnstileEnabled = isTurnstileEnabled();

  useEffect(() => {
    if (!dynamicPricing) return;
    const controller = new AbortController();
    fetch("/api/v1/delivery/zones", { signal: controller.signal })
      .then((response) => response.json())
      .then((result) => {
        if (result.success) setZones(result.data);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [dynamicPricing]);

  useEffect(() => {
    if (!quote) return;
    const timeout = setTimeout(() => {
      setQuote(null);
      setQuoteMessage("La cotización venció. Consulta el valor de nuevo.");
    }, Math.max(0, Date.parse(quote.expiresAt) - Date.now()));
    return () => clearTimeout(timeout);
  }, [quote]);

  function resetQuote() {
    quoteRequest.current?.abort();
    setQuote(null);
    setQuoting(false);
    setQuoteMessage("");
  }

  function locateDeliveryPoint() {
    resetQuote();
    if (!navigator.geolocation) {
      setQuoteMessage("Tu navegador no ofrece ubicación. Puedes cotizar con la dirección escrita.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setPoint({ latitude: coords.latitude, longitude: coords.longitude });
      setLocating(false);
    }, () => {
      setLocating(false);
      setQuoteMessage("Puedes cotizar con la dirección escrita si no compartes tu ubicación.");
    }, { timeout: 8000, enableHighAccuracy: true });
  }

  async function requestQuote() {
    resetQuote();
    if (address.trim().length < ADDRESS_MIN) {
      showErrors({ ...errors, customer_address: CHECKOUT_MESSAGES.address });
      return;
    }
    const controller = new AbortController();
    quoteRequest.current = controller;
    setQuoting(true);
    try {
      const response = await fetch("/api/v1/delivery/quote", {
        signal: controller.signal,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: direccionConBarrio(address, barrio), zoneId: zoneId || null, destination: point }),
      });
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (result.success) setQuote(result.data);
      else setQuoteMessage(result.error?.message ?? "No pudimos cotizar. Intenta de nuevo.");
    } catch {
      if (!controller.signal.aborted) setQuoteMessage("No pudimos cotizar. Intenta de nuevo.");
    } finally {
      if (!controller.signal.aborted) setQuoting(false);
    }
  }

  function clearError(field: keyof FieldErrors) {
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
  }

  function showErrors(next: FieldErrors) {
    setErrors(next);
    const first = (["customer_name", "customer_phone", "customer_address"] as const).find((f) => next[f]);
    if (first) document.getElementById(first)?.focus();
  }

  const subtotal = cartSubtotal(items);
  const isDelivery = deliveryType === "DOMICILIO";
  // Promoción por monto: el servidor es quien decide; aquí solo se anticipa.
  const freeDelivery = unlockedBenefits(promos, subtotal, deliveryType).freeDelivery;
  const needsBarrio = isDelivery && !barrio;
  const deliveryFee = obtenerBarrio(barrio)?.tarifa ?? null;
  const { fee, pending: pendingDeliveryFee } = resolverDomicilio(
    isDelivery, freeDelivery, dynamicPricing ? quote?.fee ?? null : deliveryFee,
  );
  const total = subtotal + fee;

  if (items.length === 0 && !submitting) {
    return (
      <div className="space-y-4 py-16 text-center">
        <h1 className="text-lg font-medium">Tu carrito está vacío</h1>
        <Button asChild variant="outline">
          <Link href="/#menu">Volver al menú</Link>
        </Button>
      </div>
    );
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;

    const formData = new FormData(e.currentTarget);

    const honeypot = String(formData.get("website") ?? "");
    if (honeypot) return;

    const fieldErrors = validateCustomer(formData, deliveryType);
    if (Object.keys(fieldErrors).length > 0) {
      showErrors(fieldErrors);
      return;
    }

    if (turnstileEnabled && !turnstileToken) {
      toast.error("Completa la verificación de seguridad antes de continuar.");
      return;
    }
    if (needsBarrio) return;
    if (dynamicPricing && isDelivery && !quote) {
      setQuoteMessage("Consulta el valor del domicilio antes de confirmar.");
      return;
    }

    setSubmitting(true);

    const customer = {
      customer_name: String(formData.get("customer_name") ?? ""),
      customer_phone: String(formData.get("customer_phone") ?? ""),
      customer_address: String(formData.get("customer_address") ?? ""),
      delivery_type: deliveryType,
      barrio: isDelivery ? barrio : undefined,
      // dedication: dedication ?? undefined,
      notes: String(formData.get("notes") ?? ""),
      payment_method: paymentMethod,
      accepted_terms: true,
      turnstile_token: turnstileToken ?? "",
      website: honeypot,
    };

    const payloadItems = items.map((item) => ({
      product_id: item.productId,
      quantity: item.quantity,
      addons: item.addons.map((a) => ({
        addon_id: a.id,
        quantity: a.quantity ?? 1,
        ...(a.target ? { target: a.target } : {}),
        ...(a.target === "EACH" ? { components: a.components ?? 1 } : {}),
      })),
    }));

    let result: Awaited<ReturnType<typeof placeOrder>>;
    try {
      // La firma identifica el mismo formulario tras una recarga sin guardar datos personales.
      const input = JSON.stringify([{ ...customer, turnstile_token: "" }, payloadItems]);
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
      const signature = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("");
      let attempt = attemptRef.current;
      if (attempt?.signature !== signature) {
        let id: string | null = null;
        try { id = sessionStorage.getItem(`checkout:${signature}`); } catch { /* El intento sigue disponible en memoria si el navegador bloquea el almacenamiento. */ }
        attempt = { signature, id: id || crypto.randomUUID() };
        attemptRef.current = attempt;
        try { sessionStorage.setItem(`checkout:${signature}`, attempt.id); } catch { /* El intento sigue disponible en memoria si el navegador bloquea el almacenamiento. */ }
      }
      result = await placeOrder({
        ...customer, checkout_attempt: attempt.id, delivery_pin: isDelivery ? point : undefined,
        delivery_quote: isDelivery ? quote?.quoteId : undefined,
      }, payloadItems);
      if (result.confirmationToken) {
        try { sessionStorage.removeItem(`checkout:${signature}`); } catch { /* El intento sigue disponible en memoria si el navegador bloquea el almacenamiento. */ }
        attemptRef.current = null;
      }
    } catch {
      setSubmitting(false);
      setTurnstileToken(null);
      setTurnstileResetKey((key) => key + 1);
      toast.error("No pudimos confirmar la respuesta. Reintenta con los mismos datos para recuperar tu pedido.");
      return;
    }

    if (result.error && !result.orderNumber) {
      setSubmitting(false);
      setTurnstileToken(null);
      setTurnstileResetKey((key) => key + 1);
      // Si el servidor rechaza un campo, el error se muestra junto a ese campo.
      const field = fieldForServerError(result.error);
      if (field) showErrors({ [field]: result.error });
      else toast.error(result.error);
      return;
    }

    if (!result.confirmationToken) {
      setSubmitting(false);
      setTurnstileToken(null);
      setTurnstileResetKey((key) => key + 1);
      toast.error(result.error ?? "No se pudo registrar el pedido");
      return;
    }

    clear();
    track("generate_lead", {
      order_number: result.orderNumber ?? "",
      total: subtotal,
      payment_method: paymentMethod,
    });
    startTransition(() => router.push(`/pedido/confirmado?t=${result.confirmationToken}`));
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-6">
      <TrackView event="begin_checkout" data={initialCart} />

      {/* Encabezado */}
      <div className="flex items-center gap-3">
        <Link
          href="/resumen"
          aria-label="Volver al resumen del pedido"
          className="rounded-lg border p-2 transition-colors hover:bg-muted"
        >
          <ArrowLeft className="size-4" />
        </Link>
        <div>
          <h1 className="text-2xl font-bold">Finalizar pedido</h1>
          <p className="text-sm text-muted-foreground">
            Confirma tus datos y elige cómo recibir tu pedido.
          </p>
        </div>
      </div>


      <Card>
        <CardContent className="space-y-7">
          <input
            type="text"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            className="hidden"
            aria-hidden="true"
          />

          {/* Datos de contacto */}
          <section aria-labelledby="sec-contacto" className="space-y-4">
            <SectionTitle id="sec-contacto" icon={MapPin}>
              Datos de entrega
            </SectionTitle>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="customer_name" label="Nombre" required error={errors.customer_name}>
                <Input
                  id="customer_name"
                  name="customer_name"
                  autoComplete="name"
                  autoCapitalize="words"
                  placeholder="Ej: Ana Pérez"
                  required
                  maxLength={80}
                  aria-invalid={Boolean(errors.customer_name)}
                  aria-describedby={errors.customer_name ? "customer_name-error" : undefined}
                  onChange={() => clearError("customer_name")}
                />
              </Field>
              <Field
                id="customer_phone"
                label="Teléfono / WhatsApp"
                required
                error={errors.customer_phone}
                hint="Te escribimos aquí para confirmar el pedido."
              >
                <Input
                  id="customer_phone"
                  name="customer_phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="300 000 0000"
                  required
                  maxLength={20}
                  aria-invalid={Boolean(errors.customer_phone)}
                  aria-describedby={
                    errors.customer_phone ? "customer_phone-error" : "customer_phone-hint"
                  }
                  onChange={() => clearError("customer_phone")}
                />
              </Field>
            </div>
          </section>

          {/* Forma de entrega */}
          <section aria-labelledby="sec-entrega" className="space-y-4">
            <SectionTitle id="sec-entrega" icon={Truck}>
              ¿Cómo recibes tu pedido?
            </SectionTitle>
            <OptionGroup
              labelledBy="sec-entrega"
              value={deliveryType}
              onChange={(v) => {
                setDeliveryType(v);
                resetQuote();
                clearError("customer_address");
              }}
              options={[
                {
                  value: "DOMICILIO",
                  label: "Domicilio",
                  hint: unlockedBenefits(promos, subtotal, "DOMICILIO").freeDelivery
                    ? "¡Gratis!"
                    : dynamicPricing
                      ? "Cotiza con tu dirección"
                      : "Según tu barrio",
                  Icon: Truck,
                },
                { value: "RECOGIDA", label: "Pasar a recoger", hint: "Sin costo", Icon: MapPin },
              ]}
            />

            {isDelivery && (
              <>
                <BarrioSelect
                  value={barrio}
                  onChange={(nombre) => {
                    setBarrio(nombre);
                    setPoint(undefined);
                    resetQuote();
                  }}
                />

                <Field
                  id="customer_address"
                  label="Dirección de domicilio"
                  required
                  error={errors.customer_address}
                >
                  <Input
                    id="customer_address"
                    name="customer_address"
                    autoComplete="street-address"
                    placeholder="Calle 00 #00-00, apto/torre"
                    required
                    maxLength={
                      barrio
                        ? 200 - direccionConBarrio("", barrio).length
                        : 200
                    }
                    aria-invalid={Boolean(errors.customer_address)}
                    aria-describedby={
                      errors.customer_address
                        ? "customer_address-error"
                        : undefined
                    }
                    value={address}
                    onChange={(event) => {
                      setAddress(event.target.value);
                      setPoint(undefined);
                      resetQuote();
                      clearError("customer_address");
                    }}
                  />
                </Field>
              </>
            )}

            {/* {isDelivery && (
              <div className="space-y-3 rounded-xl border bg-muted/30 p-4">
                <p className="text-xs text-muted-foreground">Comparte tu ubicación si estás en la dirección de entrega.</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" onClick={locateDeliveryPoint} disabled={locating || quoting}>
                    <MapPin className="size-4" />
                    {locating ? "Buscando ubicación…" : "Usar mi ubicación"}
                  </Button>
                  {deliveryMapConfigured && (
                    <Button type="button" variant="outline" onClick={() => setShowMap(!showMap)}>
                      {showMap ? "Cerrar mapa" : "Elegir en mapa"}
                    </Button>
                  )}
                  {point && (
                    <>
                      <Button asChild variant="link">
                        <a href={`https://www.google.com/maps/search/?api=1&query=${point.latitude},${point.longitude}`} target="_blank" rel="noreferrer">
                          Revisar punto
                        </a>
                      </Button>
                      <Button type="button" variant="ghost" onClick={() => { setPoint(undefined); resetQuote(); }}>
                        Quitar punto
                      </Button>
                    </>
                  )}
                </div>
                {showMap && deliveryMapConfigured && (
                  <DeliveryPointMap
                    key={zoneId}
                    point={point}
                    center={zones.find((zone) => zone.id === zoneId)?.center ?? undefined}
                    onChange={(value) => { setPoint(value); resetQuote(); }}
                  />
                )}
                {!dynamicPricing&&<small>{point?"Punto de entrega marcado para el domiciliario.":"Opcional · Toca el mapa donde recibirás el pedido."}</small>}
                {dynamicPricing&&<><Button type="button" variant="secondary" onClick={requestQuote} disabled={!barrio || quoting || locating || submitting}>
                  {quoting ? "Consultando…" : point ? "Confirmar punto y cotizar" : "Cotizar domicilio"}
                </Button>
                <div aria-live="polite" className="text-sm">
                  {quoteMessage || (quote && (quote.fee === null
                    ? "Valor a convenir por WhatsApp. Puedes enviar tu pedido."
                    : `Domicilio cotizado en ${formatCOP(quote.fee)}.`))}
                </div></>}
              </div>
            )} */}

            {/* <DraftDedication value={dedication} onChange={setDedication} /> */}
            <Field id="notes" label="Nota para el pedido" optional>
              <Textarea
                id="notes"
                name="notes"
                placeholder="Ej: sin cebolla, punto de cocción, referencias de la casa…"
                rows={3}
                maxLength={300}
              />
            </Field>
          </section>

          {/* Medio de pago */}
          <section aria-labelledby="sec-pago" className="space-y-4">
            <SectionTitle id="sec-pago" icon={Banknote}>
              Medio de pago
            </SectionTitle>
            <OptionGroup
              labelledBy="sec-pago"
              value={paymentMethod}
              onChange={setPaymentMethod}
              options={[
                { value: "EFECTIVO", label: "Efectivo", hint: "Pagas al recibir", Icon: Banknote },
                { value: "TRANSFERENCIA", label: "Transferencia", hint: "Te enviamos los datos", Icon: Landmark },
              ]}
            />
          </section>
        </CardContent>
      </Card>

      {/* <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShoppingBag className="size-4" />
            Tu pedido
          </CardTitle>
          <CardAction>
            <Link href="/resumen" className="text-sm font-medium text-price hover:underline">
              Editar
            </Link>
          </CardAction>
        </CardHeader>
        <CardContent>
          <ul className="space-y-1.5 text-sm">
            {items.map((item) => (
              <li key={item.key} className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="font-semibold">{item.quantity}×</span> {item.name}
                  {item.addons.length > 0 ? (
                    <span className="block text-xs text-muted-foreground">
                      + {item.addons.map((a) => addonLabel(a)).join(", ")}
                    </span>
                  ) : null}
                </span>
                <span className="shrink-0 tabular-nums">
                  {formatCOP(itemUnitPrice(item) * item.quantity)}
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card> */}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Info className="size-4" />
            Resumen
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex justify-between text-sm text-muted-foreground">
            <span>Subtotal</span>
            <span>{formatCOP(subtotal)}</span>
          </div>
          {isDelivery && freeDelivery ? (
            <div className="flex justify-between text-sm text-muted-foreground">
              <span>Domicilio</span>
              <span className="font-semibold text-emerald-600">¡Gratis!</span>
            </div>
          ) : pendingDeliveryFee ? (
            <div className="flex justify-between text-sm text-muted-foreground">
              <span>Domicilio</span>
              <span className="font-medium">{needsBarrio ? "Elige tu barrio" : dynamicPricing && !quote ? "Por cotizar" : "Valor a convenir"}</span>
            </div>
          ) : fee > 0 ? (
            <div className="flex justify-between text-sm text-muted-foreground">
              <span>Domicilio</span>
              <span>{formatCOP(fee)}</span>
            </div>
          ) : null}
          {isDelivery && fee > 0 && quote?.breakdown && (
            <div className="space-y-1 text-xs text-muted-foreground">
              {quote.breakdown.timeSurcharge > 0 && <p>Recargo de horario de {formatCOP(quote.breakdown.timeSurcharge)}</p>}
              {quote.breakdown.zoneSurcharge > 0 && <p>Recargo de barrio de {formatCOP(quote.breakdown.zoneSurcharge)}</p>}
            </div>
          )}
          <div className="flex justify-between text-base font-bold">
            <span>{pendingDeliveryFee ? "Total sin domicilio" : "Total"}</span>
            <span className="text-primary">{formatCOP(total)}</span>
          </div>
          <div
            className={cn(
              "rounded-lg border px-3 py-2.5 text-sm",
              pendingDeliveryFee
                ? "border-amber-500/30 bg-amber-500/5 text-orange-900 dark:text-amber-400"
                : "border-transparent bg-muted/40 text-muted-foreground"
            )}
          >
            {isDelivery
              ? freeDelivery
                ? "Por tu compra el domicilio va por nuestra cuenta, sin costo para ti."
                : pendingDeliveryFee
                  ? needsBarrio ? "Selecciona el barrio para ver el total con domicilio." : "El domicilio aún no está incluido. Confirmaremos el valor por WhatsApp antes del envío."
                  : dynamicPricing
                    ? "El total incluye el domicilio cotizado."
                    : "El total incluye la tarifa de tu barrio."
              : "Te avisaremos por WhatsApp para que puedas pasar a recoger tu pedido."}
          </div>
        </CardContent>
      </Card>

      {turnstileEnabled ? (
        <TurnstileWidget
          onToken={setTurnstileToken}
          resetKey={turnstileResetKey}
        />
      ) : null}

      <Button
        type="submit"
        size="lg"
        className="h-12 w-full text-base"
        disabled={
          submitting ||
          isPending ||
          needsBarrio ||
          (dynamicPricing && isDelivery && (!quote || quoting)) ||
          (turnstileEnabled && !turnstileToken)
        }
      >
        {submitting || isPending ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            Registrando pedido…
          </>
        ) : (
          `Enviar y confirmar · ${formatCOP(total)}`
        )}
      </Button>

      <p className="text-center text-xs text-muted-foreground">
        Tu pedido queda registrado y te llevamos a WhatsApp para confirmar el pago.
      </p>
    </form>
  );
}

/* ----------------------------- Piezas del formulario ----------------------------- */

function SectionTitle({
  id,
  icon: Icon,
  children,
}: {
  id: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <h2 id={id} className="flex items-center gap-2 text-base font-semibold">
      <Icon className="size-4 text-price" aria-hidden="true" />
      {children}
    </h2>
  );
}

function Field({
  id,
  label,
  required = false,
  optional = false,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  optional?: boolean;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>
        {label}
        {required ? (
          <span className="text-destructive" aria-hidden="true">
            {" "}*
          </span>
        ) : null}
        {optional ? <span className="font-normal text-muted-foreground"> (opcional)</span> : null}
      </Label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="flex items-center gap-1 text-xs font-medium text-destructive">
          <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

interface OptionItem<T extends string> {
  value: T;
  label: string;
  hint: string;
  Icon: LucideIcon;
}

/**
 * Opciones excluyentes como tarjetas: un grupo de radio accesible (Tab entra
 * al elegido, las flechas cambian la selección).
 */
function OptionGroup<T extends string>({
  labelledBy,
  value,
  onChange,
  options,
}: {
  labelledBy: string;
  value: T;
  onChange: (value: T) => void;
  options: OptionItem<T>[];
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const delta =
      e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const next = (index + delta + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  }

  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="grid grid-cols-2 gap-2 sm:gap-3">
      {options.map((o, i) => {
        const selected = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              "relative flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border-2 px-2 py-2.5 text-center transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
              selected
                ? "border-primary bg-primary/5"
                : "border-border bg-background hover:border-foreground/30 hover:bg-muted"
            )}
          >
            {selected ? (
              <CircleCheck
                className="absolute right-1.5 top-1.5 size-4 fill-primary text-primary-foreground"
                aria-hidden="true"
              />
            ) : null}
            <o.Icon className={cn("size-4", selected ? "text-price" : "text-muted-foreground")} aria-hidden="true" />
            <span className={cn("text-sm font-semibold", selected ? "text-foreground" : "text-foreground/80")}>
              {o.label}
            </span>
            <span className="text-xs text-muted-foreground">{o.hint}</span>
          </button>
        );
      })}
    </div>
  );
}
