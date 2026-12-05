import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/rate-limit";
import {
  createDeliveryQuote,
  QUOTE_COOKIE,
  QuoteError,
  quoteInputSchema,
  quoteSessionSchema,
} from "@/features/delivery/quote-service";

export async function POST(request: NextRequest) {
  const requestId = crypto.randomUUID();
  const error = (code: string, message: string, status: number) =>
    NextResponse.json({ success: false, error: { code, message }, requestId }, { status });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const { allowed } = await rateLimit(`delivery-quote:${ip}`, { windowMs: 60_000, max: 12 }, { failClosed: true });
  if (!allowed) return error("RATE_LIMITED", "Espera un momento antes de volver a cotizar.", 429);

  const body = quoteInputSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return error("INVALID_DESTINATION", "Revisa la dirección y el barrio.", 422);
  const oldSession = quoteSessionSchema.safeParse(request.cookies.get(QUOTE_COOKIE)?.value);
  const session = oldSession.success ? oldSession.data : crypto.randomUUID();
  try {
    const data = await createDeliveryQuote(body.data, session);
    const response = NextResponse.json({ success: true, data, requestId }, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set(QUOTE_COOKIE, session, {
      httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 3600,
    });
    return response;
  } catch (cause) {
    if (cause instanceof QuoteError) return error(cause.code, cause.message, cause.status);
    console.error("delivery quote failed", requestId);
    return error("QUOTE_UNAVAILABLE", "No pudimos verificar el domicilio. Intenta de nuevo.", 503);
  }
}
