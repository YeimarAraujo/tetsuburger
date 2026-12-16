import { beforeEach, expect, it, vi } from "vitest";
import { saveKitchenPeriod } from "./kitchen-actions";

const mocks = vi.hoisted(() => ({
  staff: vi.fn(), from: vi.fn(), refresh: vi.fn(),
}));
vi.mock("@/features/auth/guard", () => ({ checkStaff: mocks.staff }));
vi.mock("@/lib/bogota", () => ({ bogotaToday: () => "2026-12-16" }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from: mocks.from }) }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.refresh }));

const query = {
  insert: vi.fn().mockReturnThis(), update: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(), maybeSingle: vi.fn(),
};
const data = { from: "2026-12-01", to: "2026-12-16", opening: 0, purchases: 400, closing: 50, labor: 100, hours: 5 };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.staff.mockResolvedValue({ ok: true, userId: "operator" });
  mocks.from.mockReturnValue(query);
  query.maybeSingle.mockResolvedValue({ data: { updated_at: "new" }, error: null });
});

it("guarda los importes como datos privados y actualiza Finanzas", async () => {
  expect(await saveKitchenPeriod(data, null)).toEqual({ version: "new" });
  expect(mocks.from).toHaveBeenCalledWith("settings");
  expect(query.insert).toHaveBeenCalledWith({
    value: data, is_public: false, updated_by: "operator", key: "kitchen-period:2026-12-16:2026-12-01",
  });
  expect(mocks.refresh).toHaveBeenCalledWith("/admin/finanzas");
});

it("detecta cambios concurrentes y no sobrescribe otra versión", async () => {
  query.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
  expect((await saveKitchenPeriod(data, "old")).error).toContain("otra sesión");
  expect(query.eq).toHaveBeenCalledWith("updated_at", "old");
  expect(query.eq).toHaveBeenCalledWith("is_public", false);
  expect(mocks.refresh).not.toHaveBeenCalled();
});

it("impide guardar fuera de fecha o sin autorización", async () => {
  expect((await saveKitchenPeriod({ ...data, to: "2026-12-17" }, null)).error).toBeTruthy();
  mocks.staff.mockResolvedValueOnce({ ok: false });
  expect((await saveKitchenPeriod(data, null)).error).toBeTruthy();
  expect(mocks.from).not.toHaveBeenCalled();
});
