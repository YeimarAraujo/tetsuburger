export function contact(
  phone: string | null | undefined,
  recipient: string,
  driver: string,
) {
  const raw = (phone ?? "").trim();
  if (!/^\+?[\d\s().-]+$/.test(raw)) return null;
  const digits = raw
    .replace(/\D/g, "")
    .replace(/^0057/, "")
    .replace(/^57(?=\d{10}$)/, "");
  if (!/^(3\d{9}|60[1245678]\d{7})$/.test(digits)) return null;
  const number = "57" + digits;
  const prefix =
    "¡Hola, " +
    (recipient.trim() || "cliente") +
    "! 👋 Soy " +
    driver.trim() +
    ", domiciliario de Tetsu Burger 🍔. Tu pedido ya está listo";
  const wa = (end: string) =>
    "https://wa.me/" + number + "?text=" + encodeURIComponent(prefix + end);
  return {
    tel: "tel:+" + number,
    message: wa(
      " y estoy encargado de llevártelo. Si tienes alguna indicación adicional para encontrar tu dirección, puedes enviármela por aquí. ¡Gracias por pedir con nosotros!",
    ),
    location: wa(
      ". ¿Podrías compartirme tu ubicación por WhatsApp, preferiblemente en tiempo real, para llegar con mayor precisión y entregarte tu pedido lo antes posible? ¡Muchas gracias!",
    ),
  };
}
export type Phase = {
  received_at?: string | null;
  accepted_at?: string | null;
  departed_at?: string | null;
  handed_at?: string | null;
};
export function phaseLabel(
  job: Phase | undefined,
  status: string,
  external = false,
) {
  if (status === "CANCELADO") return "Cancelado";
  if (job?.handed_at || status === "ENTREGADO") return "Entregado";
  if (status === "EN_CAMINO") return "En camino";
  if (external) return "Externo";
  if (!job) return "Pendiente de asignación";
  return job.accepted_at
    ? "Aceptado"
    : job.received_at
      ? "Recibido"
      : "Asignado";
}
export type Fix = {
  courier_id: string;
  assignment_id: string | null;
  latitude: number;
  longitude: number;
  accuracy: number;
  speed: number | null;
  heading: number | null;
  captured_at: string;
  received_at: string;
};
export function newer(prev: Fix | undefined, next: Fix) {
  return !prev || Date.parse(next.captured_at) > Date.parse(prev.captured_at);
}
export function freshness(time: string | undefined, now: number) {
  return !time || now - Date.parse(time) > 90000;
}
export function distance(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
) {
  return (
    Math.hypot(
      a.latitude - b.latitude,
      (a.longitude - b.longitude) * Math.cos((a.latitude * Math.PI) / 180),
    ) * 111320
  );
}
export function duration(job: Phase) {
  return job.departed_at && job.handed_at
    ? Math.max(
        0,
        Math.round(
          (Date.parse(job.handed_at) - Date.parse(job.departed_at)) / 1000,
        ),
      )
    : null;
}
