import { expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import type { LabState, LabView } from "./lab";
import { POST } from "../../app/api/v1/driver/lab/route";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db }));
vi.mock("@/lib/supabase/public", () => ({ createPublicClient: vi.fn() }));
vi.mock("@/features/auth/guard", () => ({
  checkStaff: async () => ({ ok: true, userId: admin }),
}));
vi.mock("@/features/delivery/driver-api", async () => {
  const real = await import("./driver-api");
  return {
    ...real,
    requireDriver: async () => ({
      userId: uid,
      courier: { id: domi, name: "Luis" },
    }),
  };
});
vi.mock("@/features/delivery/lab", () => import("./lab"));
vi.mock("@/features/delivery/ios-alerts", () => import("./ios-alerts"));
vi.mock("@/features/delivery/push-config", () => ({pushConfig:()=>({web:false})}));
vi.mock("@/features/delivery/delivery-push", () => ({ sendLabAlert: vi.fn() }));
vi.mock("@/features/delivery/street-route", () => ({ streetRoute: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({
  rateLimit: async () => ({ allowed: true }),
}));
const admin = randomUUID(),
  uid = randomUUID(),
  domi = randomUUID(),
  invitation = randomUUID(),
  lab = randomUUID(),
  product = randomUUID();
const row = {
  id: lab,
  owner_id: admin,
  invitation,
  code: "100001",
  expires_at: new Date(Date.now() + 3600000).toISOString(),
  version: 0,
  state: { jobs: [], drivers: {}, events: [] } as LabState,
};
const visited = new Set<string>();
const db = {
  from(table: string) {
    visited.add(table);
    let changes: Partial<typeof row> | undefined,
      found = true;
    return {
      select() {
        return this;
      },
      gt() {
        return this;
      },
      eq(k: string, v: unknown) {
        if (table === "dispatch_labs" && row[k as keyof typeof row] !== v)
          found = false;
        return this;
      },
      update(change: Partial<typeof row>) {
        changes = change;
        return this;
      },
      async maybeSingle() {
        if (!found) return { data: null };
        if (table === "products")
          return { data: { name: "Demo", price: 20000 } };
        if (changes) Object.assign(row, structuredClone(changes));
        return { data: structuredClone(row) };
      },
      data: [],
    };
  },
};
async function call(
  role: string,
  action: string,
  options: Record<string, unknown> = {},
) {
  const res = await POST(
    new Request("https://test.invalid/api/v1/driver/lab", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role, action, lab, ...options }),
    }),
  );
  const json = await res.json();
  return { status: res.status, data: json.data as LabView };
}
it("cliente, administrador y domi completan un ensayo sin escribir pedidos de producción", async () => {
  expect(
    (await call("guest", "join", { invitation: randomUUID() })).status,
  ).toBe(410);
  expect(
    (await call("guest", "join", { invitation })).data.invitation,
  ).toBeUndefined();
  const added = await call("guest", "order", {
    invitation,
    product,
    point: { latitude: 10.4, longitude: -73.2 },
  });
  const job = added.data.jobs[0].id;
  const code = row.code;
  expect((await call("driver", "read", { code })).status).toBe(403);
  const joined=await call("driver", "join", { code, pushStatus:"ios-local" });
  expect(joined.data.me).toBe(domi);
  expect(joined.data.drivers[domi]).toMatchObject({alerts:false,pushStatus:"ios-local"});
  for (let rev = 0; rev < 3; rev++)
    expect((await call("admin", "next", { job, rev })).status).toBe(200);
  expect(
    (await call("guest", "assign", { invitation, job, rev: 3, target: domi }))
      .status,
  ).toBe(409);
  expect(
    (await call("admin", "assign", { job, rev: 3, target: domi })).status,
  ).toBe(200);
  expect(
    (await call("driver", "seen", { code, job })).data.jobs[0].received,
  ).toBe(true);
  expect((await call("driver", "accept", { code, job, rev: 4 })).status).toBe(
    200,
  );
  expect((await call("driver", "depart", { code, job, rev: 5 })).status).toBe(
    200,
  );
  expect(
    (await call("driver", "deliver", { code, job, rev: 6 })).data.jobs[0].stage,
  ).toBe("Entregado");
  expect([...visited].sort()).toEqual([
    "dispatch_lab_positions",
    "dispatch_labs",
    "products",
  ]);
});
