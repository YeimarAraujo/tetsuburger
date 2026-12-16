import { expect, it } from "vitest";
import { cajaTransferSchema } from "./schema";
import { transferRows } from "./transfer";
import { saldoBolsillo } from "../../lib/caja-bolsillos";
import { cashFlow } from "../finance/liquidity";

const day = "2026-12-15";
const data = {movement_date:day,desde:"COMPRAS",amount:"50700.50"};
for(const desde of ["COMPRAS","GANANCIA"] as const){
  for(const metodo of ["EFECTIVO","TRANSFERENCIA"] as const){
    it("conserva la base "+desde+" al mover desde "+metodo,()=>{
      const pair=transferRows(cajaTransferSchema.parse({...data,desde,metodo,modo:"MEDIO"}),"ref");
      expect(pair[0].metodo).toBe(metodo);
      expect(pair[1].metodo).not.toBe(metodo);
      expect(pair[0].amount).toBe(-50700.50);
      expect(pair[1].amount).toBe(50700.50);
      expect(pair.every(r=>r.bolsillo===desde&&r.ref_id==="ref")).toBe(true);
      expect(saldoBolsillo([...pair],desde).total).toBe(0);
      expect(cashFlow([...pair],day,day,day)).toMatchObject({incoming:0,outgoing:0,change:0});
    });
  }
}
it("conserva el traslado entre bases por defecto",()=>{
  const pair=transferRows(cajaTransferSchema.parse(data),"ref");
  expect(pair[1].bolsillo).toBe("GANANCIA");
  expect(pair[0].metodo).toBe(pair[1].metodo);
});
it("rechaza importe negativo, modo desconocido y fecha inválida",()=>{
  for (const invalid of [{amount:-1},{modo:"OTRO"},{movement_date:"2026-02-31"}])
    expect(cajaTransferSchema.safeParse({...data,...invalid}).success).toBe(false);
});
