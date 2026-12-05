import { loadPublicZones } from "@/features/delivery/quote-service";

export async function GET() {
  const requestId = crypto.randomUUID();
  try {
    return Response.json({ success: true, data: await loadPublicZones(), requestId });
  } catch {
    return Response.json({
      success: false, error: { code: "ZONES_UNAVAILABLE", message: "No se pudieron consultar los barrios." }, requestId,
    }, { status: 503 });
  }
}
