import { expect, it } from "vitest";
import { mealTemplate, ingredientAmounts } from "./meal-template";
const id = "00000000-0000-4000-8000-000000000001";
const recipe = {
  title: "Papas con queso",
  portions: 2,
  ingredients: [{ id, quantity: 250 }],
};
it("guarda cantidades del lote sin nombre del empleado ni precios", () => {
  const data = new FormData();
  data.set("qty-" + id, "250");
  expect(
    mealTemplate.parse({
      ...recipe,
      employee: "A",
      cost: 100,
      ingredients: ingredientAmounts([id], data),
    }),
  ).toEqual(recipe);
});
it("rechaza ingredientes repetidos, porciones y cantidades inválidas", () => {
  for (const value of [
    { title: " " },
    { portions: 0 },
    { ingredients: [] },
    { ingredients: [...recipe.ingredients, ...recipe.ingredients] },
    { ingredients: [{ id, quantity: 0.0001 }] },
  ]) {
    expect(mealTemplate.safeParse({ ...recipe, ...value }).success).toBe(false);
  }
});
