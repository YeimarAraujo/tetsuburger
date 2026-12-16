import { expect, it } from "vitest";
import { businessStatus, equilibriumStatus } from "./business-status";
import { recordedEquilibrium } from "./recorded-equilibrium";

function status(fixed: number, current=true) {
  const data=recordedEquilibrium(1000,10,500,false,
    [{id:"a",amount:fixed,includedInProductCost:false}],{a:"fixed"});
  return equilibriumStatus(data,1000,10,current);
}

it("diferencia avance parcial, equilibrio y ventas por encima de la meta",()=>{
  expect(status(600).action).toContain("2 pedidos adicionales");
  expect(status(600,false).tone).toBe("loss");
  expect(status(600).label).toBe("Por debajo del equilibrio");
  expect(status(500).label).toBe("En equilibrio");
  expect(status(250).label).toBe("Equilibrio superado");
  expect(status(500).progress).toBe(100);
  expect(status(250).progress).toBe(200);
  expect(status(0).progress).toBeUndefined();
});
it("advierte si la caja baja aunque haya utilidad y si faltan costos",()=>{
  expect(businessStatus(500,100,-20,false).tone).toBe("attention");
  expect(businessStatus(500,100,20,true).title).toBe("Resultado provisional");
  expect(businessStatus(500,-10,20,false).tone).toBe("loss");
});
