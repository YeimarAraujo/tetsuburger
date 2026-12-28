import {expect,it} from "vitest"
import {blank,designs,dedicationSchema,dedicationLines} from "./dedication"
it.each(designs)("prepara %s sin exigir ocasión ni firma",design=>{
 const card=dedicationSchema.parse({...blank,design,message:"¡Disfrútalo!"})
 const lines=dedicationLines(card)
 expect(lines.some(l=>l.text==="¡Disfrútalo!")).toBe(true)
 expect(lines.every(l=>l.center&&l.size>=8&&l.size<=44&&l.text.trim())).toBe(true)
})
it.each([" ","🙂","a ".repeat(151),"a\n".repeat(7)])("rechaza mensajes incompatibles",message=>{
 expect(dedicationSchema.safeParse({...blank,message}).success).toBe(false)
})
