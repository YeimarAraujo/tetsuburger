import { subscription } from "./web-subscription";
import { expect, it } from "vitest";
import {
  contact,
  duration,
  freshness,
  newer,
  phaseLabel,
  type Fix,
} from "./logistics";
it("genera dos conversaciones distintas para el mismo teléfono colombiano", () => {
  for (const phone of [
    "3001234567",
    "+57 (300) 123-4567",
    "573001234567",
    "00573001234567",
  ]) {
    const c = contact(phone, "Ana & José", "Luis")!;
    expect(c.tel).toBe("tel:+573001234567");
    expect(new URL(c.message).pathname).toBe("/573001234567");
    expect(new URL(c.message).searchParams.get("text")).toContain(
      "¡Hola, Ana & José! 👋 Soy Luis, domiciliario de Tetsu Burger 🍔.",
    );
    expect(new URL(c.location).searchParams.get("text")).toContain(
      "preferiblemente en tiempo real",
    );
    expect(c.location).not.toBe(c.message);
  }
  for (const phone of [null, "", "123", "3001234567ext", "0000000000"])
    expect(contact(phone, "A", "B")).toBeNull();
});
it("separa recepción, aceptación, salida y entrega del pago", () => {
  const t = new Date(0).toISOString();
  expect(phaseLabel(undefined, "LISTO")).toBe("Pendiente de asignación");
  expect(phaseLabel({}, "LISTO")).toBe("Asignado");
  expect(phaseLabel({ received_at: t }, "LISTO")).toBe("Recibido");
  expect(phaseLabel({ accepted_at: t }, "LISTO")).toBe("Aceptado");
  expect(phaseLabel({}, "EN_CAMINO")).toBe("En camino");
  expect(phaseLabel({ handed_at: t }, "EN_CAMINO")).toBe("Entregado");
  expect(phaseLabel({}, "CANCELADO")).toBe("Cancelado");
  expect(phaseLabel(undefined, "LISTO", true)).toBe("Externo");
  expect(
    duration({ departed_at: t, handed_at: new Date(120000).toISOString() }),
  ).toBe(120);
});
it("mantiene una posición por repartidor ante 10800 eventos y sus duplicados", () => {
  const fixes = new Map<string, Fix>();
  for (let i = 0; i < 3600; i++)
    for (const courier_id of ["a", "b", "c"]) {
      const fix = {
        courier_id,
        captured_at: new Date(i * 1000).toISOString(),
      } as Fix;
      if (newer(fixes.get(courier_id), fix)) fixes.set(courier_id, fix);
      if (newer(fixes.get(courier_id), fix)) throw Error("duplicado");
    }
  expect(fixes.size).toBe(3);
  for (const f of fixes.values()) {
    expect(freshness(f.captured_at, 3600000)).toBe(false);
    expect(freshness(f.captured_at, 3700000)).toBe(true);
    expect(newer(f, { ...f, captured_at: new Date(0).toISOString() })).toBe(
      false,
    );
  }
});

it("solo permite el registro de servicios push conocidos", () => {
  const keys = { auth: "a".repeat(22), p256dh: "b".repeat(87) };
  for (const endpoint of [
    "https://web.push.apple.com/Q-2",
    "https://fcm.googleapis.com/fcm/send/test:abc",
  ])
    expect(subscription.safeParse({ keys, endpoint }).success).toBe(true);
  for (const endpoint of [
    "http://127.0.0.1",
    "https://fcm.googleapis.com.example.com/a",
    "https://web.push.apple.com@localhost/",
  ])
    expect(subscription.safeParse({ keys, endpoint }).success).toBe(false);
});
