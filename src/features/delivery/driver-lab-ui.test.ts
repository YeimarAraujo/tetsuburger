import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { DriverLab } from "../../components/driver-lab";

const view = {
  id: "demo", code: "123456", me: "demo",
  drivers: {demo:{name:"Repartidor", alerts:true}},
  positions: [],
  jobs: [{id:"order", stage:"Listo", number:1, qty:1, name:"Combo", address:"Destino", driver:""}]
};
vi.mock("@/features/delivery/use-lab", () => ({useLab: () => ({view})}));
vi.mock("@/features/delivery/logistics", () => ({contact: () => null}));
vi.mock("@/features/delivery/reparto.module.css", () => ({default:{card:"card"}}));
vi.mock("../../components/lab-map", () => ({LabMap: () => null}));
vi.mock("../../components/location-permission", () => ({LocationPermission: () => null}));

it.each([
  ["Listo","Aceptar pedido"],
  ["Aceptado","En camino"],
  ["En camino","Pedido entregado"]
])("separa controles de sesión y acciones de pedido en %s", (stage, label) => {
  Object.assign(view.jobs[0], {stage, driver:stage==="Listo"?"":"demo"});
  const html=renderToStaticMarkup(createElement(DriverLab,{
    token:"", db:{} as Parameters<typeof DriverLab>[0]["db"], initial:"",
    activateAlerts: async()=>true, pushInfo:"Avisos activados en este dispositivo.", exit:()=>{}
  }));
  expect(html).toContain('<article class="card">');
  expect(html).toContain("Avisos activos");
  expect(html).not.toContain("Activar avisos");
  expect(html).toContain(">"+label+"</button>");
  expect(html.includes('aria-label="Ver ruta"')).toBe(stage!=="Listo");
  expect(html.includes("Elegir teléfono de prueba")).toBe(stage!=="Listo");
});
