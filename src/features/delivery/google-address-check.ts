import "server-only";
import { z } from "zod";

const replySchema = z.object({
  status: z.string(),
  results: z.array(z.object({
    partial_match: z.boolean().optional(),
    geometry: z.object({
      location_type: z.string(),
      location: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }),
    }),
  })).default([]),
});

/** Usar solo para comparar el destino declarado durante la solicitud de cotización. */
export async function lookupDeliveryAddress(address: string, city: string, department: string) {
  const key = process.env.GOOGLE_MAPS_SERVER_KEY?.trim();
  if (!key) return null;
  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.search = new URLSearchParams({
    address: `${address}, ${city}, ${department}`,
    components: "country:CO", region: "co", language: "es", key,
  }).toString();
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(2200) }).catch(() => null);
  if (!response?.ok) return null;
  const parsed = replySchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success || parsed.data.status !== "OK" || parsed.data.results.length !== 1) return null;
  const [result] = parsed.data.results;
  if (result.partial_match || result.geometry.location_type !== "ROOFTOP") return null;
  return { latitude: result.geometry.location.lat, longitude: result.geometry.location.lng };
}
