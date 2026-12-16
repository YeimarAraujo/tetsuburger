import { expect, it } from "vitest";
import { managementInsights } from "./management-insights";

const sample = {sales:6562000, cogs:3983799, expenses:1225400, netProfit:1352801,
  prodCost:5155600, missingCostCount:0, cancelled:12, deliveredOrdersCount:251};

it("distingue utilidad positiva de caja en descenso",()=>{
  const [margin,cash,purchases]=managementInsights(sample,-11669,0,0);
  expect(margin.value).toContain("20,6");
  expect(cash.action).toContain("la caja bajó");
  expect(purchases.value).toContain("1.171.801");
});
it("prioriza costos incompletos y compras sin clasificar",()=>{
  const cards=managementInsights({...sample,missingCostCount:2},-100,4,1);
  expect(cards[0].title).toBe("Margen provisional");
  expect(cards[1].action).not.toContain("Hay utilidad");
  expect(cards[2].value).toBe("4 sin clasificar");
});
it("no calcula porcentajes sobre cero",()=>{
  const cards=managementInsights({...sample,sales:0,netProfit:0,deliveredOrdersCount:0},0,0,0);
  expect(cards[0].title).toContain("Sin ventas");
  expect(JSON.stringify(cards)).not.toMatch(/NaN|Infinity/);
});
it("distingue una pérdida operativa y posibles duplicados",()=>{
  const cards=managementInsights({...sample,expenses:3000000,netProfit:-421799},5000,0,2);
  expect(cards[0].action).toContain("no cubre los gastos");
  expect(cards[2].value).toContain("coincidencias");
});
