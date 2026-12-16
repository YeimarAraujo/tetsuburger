import data from "../../data/valledupar_domicilios_2026.json";
import { calcularDomicilio, comunas } from "./comunas";

export function normalizar(texto: string) {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, "");
}

const ambiguos = new Set(data.zona_urbana.sectores_ambiguos.map(
  (sector) => normalizar(sector.nombre_normalizado),
));

type Barrio = { nombre: string; claves: string[]; tarifa: number | null };
const catalogo = new Map<string, Barrio>();
for (const comuna of comunas) {
  for (const nombre of comuna.barrios_principales) {
    const alias = Object.entries(comuna.alias_sectores)
      .filter(([, destino]) => destino === nombre)
      .map(([alternativo]) => alternativo);
    const claves = [nombre, ...alias].map(normalizar);
    const ambiguo = catalogo.has(nombre) || claves.some((clave) => ambiguos.has(clave));
    catalogo.set(nombre, {
      nombre, claves,
      tarifa: ambiguo ? null : calcularDomicilio(comuna.numero),
    });
  }
}

export function obtenerBarrio(nombre = "") {
  return catalogo.get(nombre);
}

const barrios = [...catalogo.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

export function buscarBarrios(texto: string) {
  const clave = normalizar(texto);
  return barrios.filter(({ claves }) => claves.some((valor) => valor.includes(clave)))
    .sort((a, b) => Number(b.claves.includes(clave)) - Number(a.claves.includes(clave)));
}

export function direccionConBarrio(direccion: string, barrio: string) {
  return direccion.trim() + ", Barrio: " + barrio;
}
