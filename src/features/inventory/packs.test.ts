import { describe, it, expect } from "vitest";
import { weighted, profileSchema, packedCount, reorder } from "./packs";
const pack = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Paquete",
  factor: 6,
  supplier: "Panadería",
};
const profile = {
  inventory_item_id: pack.id,
  revision: null,
  coverage_days: 3,
  packs: [pack],
};
describe("presentaciones", () => {
  it("admite dos proveedores y rechaza duplicados", () => {
    expect(
      profileSchema.safeParse({
        ...profile,
        packs: [
          pack,
          {
            ...pack,
            id: "00000000-0000-4000-8000-000000000002",
            supplier: "Otra",
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      profileSchema.safeParse({ ...profile, packs: [pack, pack] }).success,
    ).toBe(false);
  });
  it("valida la precisión y los días", () => {
    for (const factor of [0, -1, 1.0001, Infinity])
      expect(
        profileSchema.safeParse({ ...profile, packs: [{ ...pack, factor }] })
          .success,
      ).toBe(false);
    expect(
      profileSchema.safeParse({ ...profile, coverage_days: 0 }).success,
    ).toBe(false);
  });
  it("suma paquetes cerrados y sueltos", () => {
    expect(packedCount({ [pack.id]: "3" }, "4", [pack])).toBe(22);
    expect(
      packedCount({ [pack.id]: "3", other: "2" }, "0,5", [
        pack,
        { ...pack, id: "other", factor: 8 },
      ]),
    ).toBe(34.5);
  });
  it("distingue vacío de cero y rechaza fracciones de paquete", () => {
    expect(packedCount({}, "", [pack])).toBeNull();
    expect(packedCount({}, "0", [pack])).toBe(0);
    expect(packedCount({ [pack.id]: "1.5" }, "0", [pack])).toBeNull();
  });
  it("pondera solo stock con costo válido", () => {
    expect(weighted(6, 1000, 4, 7200, 6)).toBe(1160);
    expect(weighted(6, 0, 4, 7200, 6)).toBe(1200);
    expect(weighted(0, 900, 4, 7200, 6)).toBe(1200);
    expect(weighted(5, 1, 1, 0, 1)).toBeNull();
  });
  it("redondea paquetes hacia arriba y protege el mínimo", () => {
    expect(reorder(18 * 28, 8, 4, 3, pack)).toMatchObject({
      packages: 8,
      missing: 46,
      target: 54,
    });
    expect(reorder(0, 1, 7, 3, pack).packages).toBe(1);
    expect(reorder(0, 10, 7, 3, pack).packages).toBe(0);
    expect(reorder(0, 1, 7, 3).packages).toBeNull();
  });
});
