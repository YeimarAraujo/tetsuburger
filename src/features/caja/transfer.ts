import { BOLSILLO_LABEL } from "../../lib/caja-bolsillos";
import type { CajaTransferInput } from "./schema";

export function transferRows(data: CajaTransferInput, refId: string) {
  const sameBase = data.modo === "MEDIO";
  const otherBase = data.desde === "COMPRAS" ? "GANANCIA" : "COMPRAS";
  const otherMethod = data.metodo === "EFECTIVO" ? "TRANSFERENCIA" : "EFECTIVO";
  const note = data.description ? " · " + data.description : "";
  const common = {
    movement_date: data.movement_date,
    tipo: "TRASLADO" as const,
    fuente: sameBase ? "Cambio de medio" : "Traslado entre bases",
    ref_type: "traslado",
    ref_id: refId,
  };
  return [
    {
      ...common, bolsillo: data.desde, metodo: data.metodo, amount: -data.amount,
      description: "Traslado a " + (sameBase ? otherMethod.toLowerCase() : BOLSILLO_LABEL[otherBase]) + note,
    },
    {
      ...common, bolsillo: sameBase ? data.desde : otherBase, metodo: sameBase ? otherMethod : data.metodo,
      amount: data.amount,
      description: "Traslado desde " + (sameBase ? data.metodo.toLowerCase() : BOLSILLO_LABEL[data.desde]) + note,
    },
  ] as const;
}
