import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { changeDriverDelivery, driverRoute, parseBody, requireDriver } from "./driver-api";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/public", () => ({ createPublicClient: vi.fn() }));

describe("contrato de acceso de reparto", () => {
  it("rechaza una consulta sin sesión y marca la respuesta privada", async () => {
    const get = driverRoute(requireDriver);
    const response = await get(new Request("http://test.local/api/v1/driver/me"));
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({
      success: false, requestId: expect.any(String), error: { code: "UNAUTHENTICATED" },
    });
  });

  it("pide sesión antes de aceptar una oferta", async () => {
    const accept = driverRoute((request) => changeDriverDelivery(request, "00000000-0000-4000-8000-000000000001", false));
    const response = await accept(new Request("http://test.local", {
      method: "POST", body: JSON.stringify({ version: 1 }),
    }));
    expect(response.status).toBe(401);
  });

  it("devuelve el contrato de error ante JSON inválido", async () => {
    const update = driverRoute((request) => parseBody(request, z.object({ version: z.number().int() })));
    const response = await update(new Request("http://test.local", { method: "POST", body: "{" }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ success: false, error: { code: "INVALID_INPUT" } });
  });
});
