import data from "../../data/valledupar_domicilios_2026.json";

export const comunas = data.zona_urbana.comunas;

export function calcularDomicilio(comuna: number): number {
  const zona = comunas.find((item) => item.numero === comuna);
  if (!zona) throw new Error("Comuna fuera de cobertura");
  return zona.precio_domicilio_cop;
}

export function resolverDomicilio(
  esEntrega: boolean,
  gratis: boolean,
  tarifa: number | null,
) {
  if (!esEntrega || gratis) return { fee: 0, pending: false };
  return { fee: tarifa ?? 0, pending: tarifa === null };
}
