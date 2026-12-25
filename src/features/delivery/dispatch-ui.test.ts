import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { KitchenTicket, ticket } from "../../components/admin/orders/kitchen-ticket";
import type { BoardOrder } from "@/components/admin/orders/orders-board";

vi.mock("@/components/ui/button", () => ({
  Button: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock("@/lib/order-edit", () => import("../../lib/order-edit"));
vi.mock("@/lib/payments", () => import("../../lib/payments"));
vi.mock("@/lib/addons", () => import("../../lib/addons"));
vi.mock("@/lib/format", () => import("../../lib/format"));

vi.mock("@/features/orders/consumption-actions", () => ({
  getOrderConsumptionBreakdown: vi.fn(),
}));

// Nuevos mocks para la integración de Tetsu Print.

vi.mock("@/features/orders/kitchen-ticket-lines", () =>
  import("../orders/kitchen-ticket-lines")
);

vi.mock("@/features/orders/print-actions", () => ({
  enqueueKitchenPrint: vi.fn(),
  kitchenPrintStatus: vi.fn(),
}));

it.each([
  ["WEB", "PENDIENTE", 1, true],
  ["WEB", "CONFIRMADO", 1, true],
  ["MANUAL", "CONFIRMADO", 1, true],
  ["WEB", "CANCELADO", 1, false],
  ["WEB", "PENDIENTE", 0, false],
] as const)(
  "comanda %s %s con %i productos",
  (origin, status, count, visible) => {
    const order = {
      origin,
      status,
      items: Array(count).fill({}),
    } as unknown as BoardOrder;

    const html = renderToStaticMarkup(
      createElement(KitchenTicket, { order })
    );

    expect(html.includes("Comanda")).toBe(visible);
  }
);

it.each(["RECOGIDA", "LOCAL", "DOMICILIO"])(
  "identifica la recogida en la comanda de %s",
  (delivery_type) => {
    const lines: string[] = [];

    const ctx = {
      measureText: (s: string) => ({ width: s.length * 12 }),
      fillRect: vi.fn(),
      fillText: (s: string) => lines.push(s),
    };

    vi.stubGlobal("document", {
      createElement: () => ({
        getContext: () => ctx,
        toDataURL: () => "data:image/png;base64,AQ==",
      }),
    });

    try {
      const order = {
        order_number: 12,
        customer_name: "Ana",
        origin: "WEB",
        status: "PENDIENTE",
        delivery_type,
        created_at: "2026-12-17T12:00:00Z",
        payment_method: "TRANSFERENCIA",
        items: [
          {
            product_name: "Combo",
            quantity: 1,
            unit_price: 20000,
          },
        ],
        total: 20000,
        subtotal: 20000,
      } as unknown as BoardOrder;

      ticket(order, "Comanda", []);

      expect(lines.includes("RECOGER EN EL LOCAL")).toBe(
        delivery_type === "RECOGIDA"
      );

      expect(lines).toContain("PENDIENTE DE CONFIRMACIÓN");
    } finally {
      vi.unstubAllGlobals();
    }
  }
);

it("la PWA visible no solicita silencio y vibración simultáneos", async () => {
  const listeners: Record<string, (e: unknown) => void> = {};

  const showNotification = vi.fn();
  const postMessage = vi.fn();

  runInNewContext(readFileSync("public/reparto-sw.js", "utf8"), {
    self: {
      addEventListener: (
        name: string,
        fn: (typeof listeners)[string]
      ) => {
        listeners[name] = fn;
      },
      registration: { showNotification },
      clients: {
        matchAll: async () => [
          {
            visibilityState: "visible",
            postMessage,
          },
        ],
      },
    },
  });

  let task: Promise<void> | undefined;

  const id = "4e002f50-6157-4872-b20e-646d33d262eb";

  listeners.push({
    data: {
      json: () => ({
        id,
        lab: "123456",
        event: "ASSIGNED",
      }),
    },
    waitUntil: (p: Promise<void>) => {
      task = p;
    },
  });

  await task;

  expect(postMessage).toHaveBeenCalledWith({
    lab: "123456",
    notice: id,
  });

  expect(showNotification.mock.calls[0][1]).toMatchObject({
    silent: true,
  });

  expect(showNotification.mock.calls[0][1]).not.toHaveProperty(
    "vibrate"
  );
});

it("la alerta abre el pedido incluso sin ventanas de reparto abiertas", async () => {
  const listeners: Record<
    string,
    (e: unknown) => Promise<void>
  > = {};

  const showNotification = vi.fn();
  const openWindow = vi.fn();

  runInNewContext(readFileSync("public/reparto-sw.js", "utf8"), {
    self: {
      addEventListener: (
        type: string,
        fn: (typeof listeners)[string]
      ) => {
        listeners[type] = fn;
      },
      clients: {
        matchAll: async () => [],
        openWindow,
      },
      registration: {
        showNotification,
      },
    },
  });

  const data = {
    id: "11223344-1234-4567-8901-112233445566",
    event: "ASSIGNED",
  };

  const waitUntil = (p: Promise<void>) => p;

  await listeners.push({
    data: {
      json: () => data,
    },
    waitUntil,
  });

  expect(showNotification).toHaveBeenCalledWith(
    "Tetsu Delivery",
    expect.objectContaining({
      tag: data.id + ":ASSIGNED",
      renotify: false,
    })
  );

  await listeners.notificationclick({
    notification: {
      data,
      close: vi.fn(),
    },
    waitUntil,
  });

  expect(openWindow).toHaveBeenCalledWith("/reparto#" + data.id);
});

it.each(["Cocina", "Despacho"] as const)(
  "prioridad y ancho térmico de %s",
  (mode) => {
    const lines: string[] = [];

    const ctx = {
      measureText: (s: string) => ({ width: s.length * 12 }),
      fillRect: vi.fn(),
      fillText: (s: string) => lines.push(s),
    };

    vi.stubGlobal("document", {
      createElement: () => ({
        getContext: () => ctx,
        toDataURL: () => "data:image/png;base64,AQ==",
      }),
    });

    try {
      const order = {
        order_number: 12,
        customer_name: "Ana López",
        customer_phone: "3001234567",
        customer_address: "Calle 38, Barrio: Centro",
        notes: "Torre " + "A".repeat(90),
        delivery_type: "DOMICILIO",
        created_at: "2026-12-17T12:00:00Z",
        items: [
          {
            product_name: "Doble",
            quantity: 2,
            order_item_addons: [
              {
                addon_name: "Queso",
                quantity: 2,
              },
            ],
          },
        ],
      } as unknown as BoardOrder;

      const file = ticket(order, mode, ["Sin cebolla"], "Pedro");

      expect(file.type).toBe("image/png");
      expect(lines.every((l) => l.length * 12 <= 360)).toBe(true);

      const text = lines.join(" ");

      for (const s of [
        "Ana López",
        "3001234567",
        "Barrio: Centro",
        "Queso",
        "Sin cebolla",
        "Pedro",
        "Torre",
        "2 x Doble",
      ]) {
        expect(text).toContain(s);
      }

      expect(text.indexOf("Ana López")).toBeLessThan(
        text.indexOf("Doble")
      );
    } finally {
      vi.unstubAllGlobals();
    }
  }
);
