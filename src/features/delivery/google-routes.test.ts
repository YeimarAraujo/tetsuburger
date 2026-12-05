import { afterEach, describe, expect, it, vi } from "vitest";
import { computeDeliveryRoute } from "./google-routes";

vi.mock("server-only", () => ({}));

const origin = { latitude: 10, longitude: -73 };
const destination = { latitude: 10.01, longitude: -73.01 };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Google Routes", () => {
  it("evita la consulta cuando falta la clave", async () => {
    const fetch = vi.fn();
    vi.stubEnv("GOOGLE_MAPS_SERVER_KEY", "");
    vi.stubGlobal("fetch", fetch);
    await expect(computeDeliveryRoute({ origin, destination })).rejects.toMatchObject({ code: "PROVIDER_DISABLED" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reintenta una sola vez y pide la polilínea únicamente para navegación", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ routes: [{ distanceMeters: 1840, duration: "234.3s", polyline: { encodedPolyline: "ejemplo" } }] }));
    vi.stubEnv("GOOGLE_MAPS_SERVER_KEY", "local-test");
    vi.stubEnv("DELIVERY_GOOGLE_TRAVEL_MODE", "DRIVE");
    vi.stubGlobal("fetch", fetch);
    await expect(computeDeliveryRoute({ origin, destination, includePolyline: true })).resolves.toEqual({
      distanceMeters: 1840, durationSeconds: 235, encodedPolyline: "ejemplo",
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0][1].headers["X-Goog-FieldMask"]).toBe("routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline");
  });

  it("rechaza datos malformados sin inventar una ruta", async () => {
    vi.stubEnv("GOOGLE_MAPS_SERVER_KEY", "local-test");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ routes: [{ duration: "N/A" }] })));
    await expect(computeDeliveryRoute({ origin, destination })).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
  });

  it("conserva la advertencia de Google cuando presenta una ruta para motos", async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({
      routes: [{ distanceMeters: 1900, duration: "120s", warnings: ["Vía estrecha"] }],
    }));
    vi.stubEnv("GOOGLE_MAPS_SERVER_KEY", "local-test");
    vi.stubEnv("DELIVERY_GOOGLE_TRAVEL_MODE", "TWO_WHEELER");
    vi.stubGlobal("fetch", fetch);
    await expect(computeDeliveryRoute({ origin, destination, includePolyline: true })).resolves.toMatchObject({
      warning: expect.stringContaining("Vía estrecha"),
    });
    expect(fetch.mock.calls[0][1].headers["X-Goog-FieldMask"]).toContain("routes.warnings");
  });
});
