import "server-only";
import { z } from "zod";

export const coordinates = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

type Point = z.infer<typeof coordinates>;
type RouteErrorCode = "PROVIDER_DISABLED" | "PROVIDER_UNAVAILABLE" | "ROUTE_NOT_FOUND";

export class GoogleRouteError extends Error {
  constructor(public readonly code: RouteErrorCode) {
    super(code);
  }
}

const routeResponse = z.object({
  routes: z.array(z.object({
    distanceMeters: z.number().int().nonnegative(),
    duration: z.string().regex(/^\d+(\.\d{1,9})?s$/),
    polyline: z.object({ encodedPolyline: z.string().min(1) }).optional(),
    warnings: z.array(z.string()).optional(),
  })).default([]),
});

export async function computeDeliveryRoute({
  origin,
  destination,
  includePolyline = false,
}: {
  origin: Point;
  destination: Point;
  includePolyline?: boolean;
}) {
  const key = process.env.GOOGLE_MAPS_SERVER_KEY?.trim();
  if (!key) throw new GoogleRouteError("PROVIDER_DISABLED");

  const fields = ["routes.distanceMeters", "routes.duration"];
  if (includePolyline) fields.push("routes.polyline.encodedPolyline");
  const mode = process.env.DELIVERY_GOOGLE_TRAVEL_MODE === "TWO_WHEELER" ? "TWO_WHEELER" : "DRIVE";
  if (includePolyline && mode === "TWO_WHEELER") fields.push("routes.warnings");
  const body = JSON.stringify({
    origin: { location: { latLng: coordinates.parse(origin) } },
    destination: { location: { latLng: coordinates.parse(destination) } },
    travelMode: mode,
    routingPreference: "TRAFFIC_UNAWARE",
    languageCode: "es-CO",
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(2200),
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": fields.join(",") },
      body,
    }).catch(() => null);

    if (!response?.ok) {
      if (attempt === 0 && (!response || response.status >= 500)) continue;
      throw new GoogleRouteError("PROVIDER_UNAVAILABLE");
    }

    const parsed = routeResponse.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new GoogleRouteError("PROVIDER_UNAVAILABLE");
    const route = parsed.data.routes[0];
    if (!route) throw new GoogleRouteError("ROUTE_NOT_FOUND");
    const durationSeconds = Math.ceil(Number(route.duration.slice(0, -1)));
    if (!Number.isSafeInteger(durationSeconds)) throw new GoogleRouteError("PROVIDER_UNAVAILABLE");

    const warning = includePolyline && mode === "TWO_WHEELER"
      ? ["Las rutas para motos están en fase beta y pueden omitir tramos adecuados.", ...(route.warnings ?? [])].join(" ")
      : null;

    return {
      distanceMeters: route.distanceMeters,
      durationSeconds,
      encodedPolyline: route.polyline?.encodedPolyline ?? null,
      ...(warning ? { warning } : {}),
    };
  }

  throw new GoogleRouteError("PROVIDER_UNAVAILABLE");
}
