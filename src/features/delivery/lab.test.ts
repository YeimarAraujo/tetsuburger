import { expect, it } from "vitest";
import { transition, logLab, type LabState, type LabJob } from "./lab";
function sample(): LabJob {
  return {
    id: "example",
    created: "2026-12-18",
    number: 1,
    name: "Combo",
    price: 100,
    qty: 1,
    address: "Centro",
    destination: { latitude: 10, longitude: -73 },
    stage: "Pendiente",
    rev: 0,
  };
}
it("solo el operador prepara y la primera aceptación gana", () => {
  const j = sample();
  expect(transition(j, "next", 0, "guest")).toBe(false);
  for (let n = 0; n < 3; n++)
    expect(transition(j, "next", n, "admin")).toBe(true);
  expect(transition(j, "accept", 3, "guest")).toBe(false);
  expect(transition(j, "accept", 3, "a")).toBe(true);
  expect(transition(j, "accept", 3, "b")).toBe(false);
  expect(transition(j, "depart", 4, "b")).toBe(false);
  expect(transition(j, "depart", 4, "a")).toBe(true);
  expect(transition(j, "deliver", 5, "a")).toBe(true);
  expect(transition(j, "cancel", 6, "guest")).toBe(false);
});
it("reasignar invalida la entrega anterior, liberar y cancelar conservan el aislamiento", () => {
  const j = sample();
  j.stage = "Listo";
  expect(transition(j, "assign", 0, "admin", "a")).toBe(true);
  expect(transition(j, "accept", 1, "a")).toBe(true);
  expect(transition(j, "assign", 2, "admin", "b")).toBe(true);
  expect(transition(j, "depart", 3, "a")).toBe(false);
  expect(transition(j, "offer", 3, "admin")).toBe(true);
  expect(j.driver).toBeUndefined();
  expect(transition(j, "cancel", 4, "guest")).toBe(true);
  expect(transition(j, "accept", 5, "b")).toBe(false);
});
it("acota el historial temporal", () => {
  const state: LabState = { jobs: [], events: [], drivers: {} };
  for (let i = 0; i < 250; i++) logLab(state, String(i));
  expect(state.events.length).toBe(200);
  expect(state.events[0].text).toBe("249");
});

it("el administrador puede completar una entrega en ruta una sola vez",()=>{
 const j=sample();
 j.driver="a";j.stage="En camino";
 expect(transition(j,"deliver",0,"b")).toBe(false);
 expect(transition(j,"deliver",0,"admin")).toBe(true);
 expect(j.stage).toBe("Entregado");
 expect(transition(j,"deliver",1,"a")).toBe(false);
});
