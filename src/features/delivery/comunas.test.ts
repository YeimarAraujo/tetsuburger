import { describe, expect, it } from "vitest";
import { calcularDomicilio, resolverDomicilio } from "./comunas";

describe("Domicilios de Valledupar", () => {
  it.each([7000, 6000, 6000, 6000, 7000, 7000].map((fee, i) => [i + 1, fee]))(
    "comuna %i cobra %i COP",
    (numero, fee) => {
      expect(resolverDomicilio(true, false, calcularDomicilio(numero)))
        .toEqual({ fee, pending: false });
    },
  );

  it.each([0, 7, -1, 1.5, NaN])("rechaza comuna %s", (numero) => {
    expect(() => calcularDomicilio(numero)).toThrow("Comuna fuera de cobertura");
  });

  it("deja pendiente la cotización manual", () => {
    expect(resolverDomicilio(true, false, null)).toEqual({ fee: 0, pending: true });
  });

  it.each([null, 7000])("respeta recogida y promoción con tarifa %s", (fee) => {
    expect(resolverDomicilio(false, false, fee)).toEqual({ fee: 0, pending: false });
    expect(resolverDomicilio(true, true, fee)).toEqual({ fee: 0, pending: false });
  });
});
