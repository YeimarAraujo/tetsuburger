import {it,expect} from "vitest";
import {historyFilters,legacyPage} from "./history-page";
it("rechaza fechas y páginas inválidas",()=>{
 for(const q of ["page=-1","day=2026-02-30","state=otro","page=1.2"])expect(historyFilters(new URLSearchParams(q))).toBeNull();
});
it("suma todas las páginas y filtra por fecha de Bogotá, barrio y caja",()=>{
 const rows=Array.from({length:24},(_,order_number)=>({order_number,neighborhood:"Centro",rate:5000,pending_cash:order_number%2===0,delivered_at:"2026-12-01T02:00:00Z"}));
 const page=legacyPage(rows,historyFilters(new URLSearchParams("page=1&q=Centro&day=2026-11-30&state=pending"))!);
 expect(page.rows).toHaveLength(2);
 expect(page.count).toBe(12);
 expect(page.daily["2026-11-30"]).toBe(60000);
 expect(page.total).toBe(60000);
});
