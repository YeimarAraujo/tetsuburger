import { describe, expect, it } from "vitest";
import { buscarBarrios, direccionConBarrio, obtenerBarrio } from "./barrios";

describe("Barrio de entrega", () => {
  it("busca por alias, fragmentos y sin tildes", () => {
    expect(buscarBarrios("  el centro ")[0].nombre).toBe("Centro");
    expect(buscarBarrios("guatapu")[0].nombre).toBe("Guatapurí");
    expect(buscarBarrios("kenedy")[0].nombre).toBe("Kennedy");
  });

  it("acepta solo nombres del catálogo y calcula el importe", () => {
    expect(obtenerBarrio()).toBeUndefined();
    expect(obtenerBarrio("Centr")).toBeUndefined();
    expect(obtenerBarrio("Centro")?.tarifa).toBe(7000);
    expect(obtenerBarrio("12 de Octubre")?.tarifa).toBe(6000);
  });

  it("no duplica San Antonio y deja los barrios ambiguos pendientes", () => {
    expect(buscarBarrios("San Antonio").filter(b => b.nombre === "San Antonio")).toHaveLength(1);
    for (const nombre of ["San Antonio", "Santa Rosa", "El Edén", "Alta Gracia", "Paraíso II"]) {
      expect(obtenerBarrio(nombre)?.tarifa).toBeNull();
    }
  });

  it("incluye el barrio y la dirección en el pedido y WhatsApp", () => {
    expect(direccionConBarrio(" Calle 15 #8-20 ", "Centro")).toBe("Calle 15 #8-20, Barrio: Centro");
  });
});
