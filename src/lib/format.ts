const TIMEZONE = "America/Bogota";

/** Convierte cualquier valor a número finito (0 si no lo es). */
export function toFiniteNumber(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

const paymentFormatter = new Intl.NumberFormat("es-CO", {
  style: "currency", currency: "COP", minimumFractionDigits: 0, maximumFractionDigits: 2,
});

export function formatPaymentCOP(amount: number | string): string {
  return paymentFormatter.format(Math.round(toFiniteNumber(amount) * 100) / 100 || 0);
}

/** Formatea montos en COP sin decimales: 68000 -> "$68.000" */
export function formatCOP(amount: number | string): string {
  const parsed = typeof amount === "string" ? parseFloat(amount) : amount;
  // Math.round(...) || 0 convierte -0 (y valores que redondean a 0) en 0 para no mostrar "-$ 0".
  const value = Number.isFinite(parsed) ? Math.round(parsed) || 0 : 0;
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
}

/** Monto compacto para ejes y etiquetas de gráficas: 1250000 -> "$1,3 M" */
export function formatCOPCompact(amount: number): string {
  const value = Number.isFinite(amount) ? amount : 0;
  if (Math.abs(value) < 1000) return formatCOP(value);
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

/** Fecha legible en hora de Colombia: "24/08/2026, 8:45 p.m." */
export function formatDateTime(date: string | Date): string {
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: TIMEZONE,
  }).format(new Date(date));
}

/** Solo fecha: "24/08/26" */
export function formatDate(date: string | Date): string {
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "short",
    timeZone: TIMEZONE,
  }).format(new Date(date));
}

/** Solo hora: "8:45 PM" */
export function formatTime(date: string | Date): string {
  return new Intl.DateTimeFormat("es-CO", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: TIMEZONE,
  }).format(new Date(date));
}

/** Número de pedido con formato #00001 */
export function formatOrderNumber(n: number): string {
  return `#${String(n).padStart(5, "0")}`;
}
