import { z } from "zod";
import type { TicketLine } from "./kitchen-ticket-lines";
export const designs = [
  "Minimalista",
  "Romántica",
  "Sorpresa",
  "Cumpleaños",
  "Tetsu",
] as const;
export const blank = {
  to: "",
  from: "",
  message: "",
  occasion: "",
  design: designs[0] as (typeof designs)[number],
};
const field = (n: number) =>
  z
    .string()
    .trim()
    .max(n)
    .regex(
      /^[\x20-\x7e\u00a0-\u00ff¿¡…“”‘’–—♥]*$/u,
      "Usa texto sin emojis ni saltos de línea en los nombres.",
    );
export const dedicationSchema = z
  .object({
    to: field(40),
    from: field(40),
    occasion: field(32),
    design: z.enum(designs),
    message: z
      .string()
      .trim()
      .min(1, "Escribe un mensaje.")
      .max(300)
      .regex(
        /^[\x20-\x7e\u00a0-\u00ff…“”‘’–—♥\n]*$/u,
        "Usa texto sin emojis ni caracteres especiales.",
      )
      .refine(
        (s) => s.split("\n").length <= 6,
        "Usa hasta seis líneas de texto.",
      )
      .refine(
        (s) => !s.split(/\s/).some((w) => w.length > 22),
        "Separa las palabras de más de 22 caracteres.",
      ),
  })
  .strict();
export type Dedication = z.infer<typeof dedicationSchema>;
export type Entry = {
  order_id: string;
  revision: string;
  content: Dedication;
  job: string | null;
  state: string | null;
};
export function dedicationLines(d: Dedication) {
  const lines: TicketLine[] = [];
  function add(text: string, size: number, invert = false) {
    if (text.trim())
      lines.push({ text: text.trim(), size, center: true, invert });
  }
  const index = designs.indexOf(d.design);
  const rule = [
    "·  ·  ·",
    "---  ♥  ---",
    "*   *   *",
    "*  ·  *  ·  *",
    "-  -  -  -  -",
  ][index];
  add(
    d.occasion ||
      [
        "",
        "Con mucho cariño",
        "Una sorpresa para ti",
        "¡Feliz cumpleaños!",
        "Un detalle para ti",
      ][index],
    24,
    index === 2 || index === 4,
  );
  if (d.to) add("Para " + d.to, 26);
  add(rule, 18);
  for (const line of d.message.split("\n")) add(line, 21);
  add(rule, 18);
  add(d.from, 24);
  if (index === 4) add("TETSU BURGER", 18);
  return lines;
}
