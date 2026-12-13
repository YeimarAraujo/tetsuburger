import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { updateSession } from "./middleware";

const getUser = vi.hoisted(() => vi.fn());
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: { getUser } }),
}));

it("permite volver al login con una sesión sin acceso al panel", async () => {
  getUser.mockResolvedValue({ data: { user: { id: "courier" } } });
  const response = await updateSession(new NextRequest("https://example.test/admin/login?acceso=perfil"));
  expect(response.headers.get("location")).toBeNull();
  expect(response.headers.get("x-middleware-next")).toBe("1");
});

it("redirige al login si una ruta protegida recibe una petición sin sesión", async () => {
  getUser.mockResolvedValue({ data: { user: null } });
  const response = await updateSession(new NextRequest("https://example.test/admin"));
  expect(response.headers.get("location")).toBe("https://example.test/admin/login");
});
