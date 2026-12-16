import { z } from "zod";
type Point = { latitude: number; longitude: number };
const pair = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
]);
const line = z.array(pair).min(2).max(20000);
const geo = z.object({
  features: z
    .array(
      z.object({
        properties: z.object({ distance: z.number(), time: z.number() }),
        geometry: z.object({ coordinates: z.array(line).min(1) }),
      }),
    )
    .min(1),
});
const osrm = z.object({
  routes: z
    .array(
      z.object({
        distance: z.number(),
        duration: z.number(),
        geometry: z.object({ coordinates: line }),
      }),
    )
    .min(1),
});
export function parseStreetRoute(raw: unknown, geoapify: boolean) {
  if (geoapify) {
    const r = geo.parse(raw).features[0];
    return {
      distanceMeters: r.properties.distance,
      durationSeconds: r.properties.time,
      path: r.geometry.coordinates.flat().map(([x, y]) => [y, x]),
    };
  }
  const r = osrm.parse(raw).routes[0];
  return {
    distanceMeters: r.distance,
    durationSeconds: r.duration,
    path: r.geometry.coordinates.map(([x, y]) => [y, x]),
  };
}
export async function streetRoute(a: Point, b: Point) {
  const key = process.env.GEOAPIFY_API_KEY;
  const url = key
    ? "https://api.geoapify.com/v1/routing?" +
      new URLSearchParams({
        waypoints:
          a.latitude + "," + a.longitude + "|" + b.latitude + "," + b.longitude,
        mode: "drive",
        apiKey: key,
      })
    : (process.env.OSRM_BASE_URL || "https://router.project-osrm.org") +
      "/route/v1/driving/" +
      a.longitude +
      "," +
      a.latitude +
      ";" +
      b.longitude +
      "," +
      b.latitude +
      "?overview=full&geometries=geojson";
  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(6500),
    headers: {
      "User-Agent": "TetsuDelivery/1.0 (https://tetsuburger.vercel.app)",
    },
  });
  if (!res.ok) throw new Error("Ruta no disponible");
  return {
    ...parseStreetRoute(await res.json(), !!key),
    provider: key ? "Geoapify" : "OSRM",
  };
}
