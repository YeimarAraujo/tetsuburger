import "server-only";

import { createHash } from "node:crypto";
import { z } from "zod";
import { computeOpenStatus } from "@/lib/business-hours";
import { ADDRESS_MIN } from "@/lib/checkout-validation";
import { createAdminClient } from "@/lib/supabase/admin";
import { calculateDeliveryPrice, ratePlanSchema, zoneModeSchema } from "./pricing";
import { computeDeliveryRoute, coordinates, GoogleRouteError } from "./google-routes";
import { lookupDeliveryAddress } from "./google-address-check";

export const QUOTE_COOKIE = "tetsu_delivery_session";
export const quoteSessionSchema = z.string().uuid();
export const quoteInputSchema = z.object({
  address: z.string().trim().min(ADDRESS_MIN).max(200),
  zoneId: z.string().uuid().nullable(),
  destination: coordinates.optional(),
});

const zoneSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  mode: zoneModeSchema,
  amount: z.number().int().min(0).max(1_000_000),
  latitude: coordinates.shape.latitude.nullable(),
  longitude: coordinates.shape.longitude.nullable(),
  radius_meters: z.number().int().positive().nullable(),
});

type Zone = z.infer<typeof zoneSchema>;
type Point = z.infer<typeof coordinates>;

const planDetailsSchema = z.object({
  id: z.string().uuid(),
  kitchen_latitude: coordinates.shape.latitude,
  kitchen_longitude: coordinates.shape.longitude,
  kitchen_city: z.string(),
  kitchen_department: z.string(),
});

export function isDynamicPricingEnabled(settings: Record<string, unknown>) {
  return settings.delivery_module_enabled === true && settings.delivery_dynamic_pricing_enabled === true;
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function quoteCredentials(session: string, address: string) {
  return { sessionHash: hash(session), addressHash: hash(address.trim().normalize("NFC")) };
}

function distanceBetween(from: Point, to: Point) {
  const toRadians = Math.PI / 180;
  const latDelta = (to.latitude - from.latitude) * toRadians;
  const lngDelta = (to.longitude - from.longitude) * toRadians;
  const haversine = Math.sin(latDelta / 2) ** 2
    + Math.cos(to.latitude * toRadians) * Math.cos(from.latitude * toRadians) * Math.sin(lngDelta / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

function zoneCovers(zone: Zone, point: Point) {
  if (zone.radius_meters === null || zone.latitude === null || zone.longitude === null) return false;
  return distanceBetween(point, { latitude: zone.latitude, longitude: zone.longitude }) <= zone.radius_meters;
}

type Price = Extract<ReturnType<typeof calculateDeliveryPrice>, { status: "QUOTED" }>;

export class QuoteError extends Error {
  constructor(public readonly code: string, message: string, public readonly status: number) {
    super(message);
  }
}

const unavailable = () => new QuoteError("QUOTE_UNAVAILABLE", "No pudimos verificar el domicilio. Intenta de nuevo.", 503);

export async function loadPublicZones() {
  const db = createAdminClient();
  const { data: flags, error: flagError } = await db.from("settings").select("key,value")
    .in("key", ["delivery_module_enabled", "delivery_dynamic_pricing_enabled"]);
  if (flagError) throw unavailable();
  if (!isDynamicPricingEnabled(Object.fromEntries((flags ?? []).map((row) => [row.key, row.value])))) return [];
  const { data, error } = await db.from("delivery_zones").select("id,name,mode,latitude,longitude").eq("active", true).order("name");
  if (error) throw unavailable();
  return (data ?? []).map(({ id, name, mode, latitude, longitude }) => ({
    id, name, mode, center: latitude === null || longitude === null ? null : { latitude, longitude },
  }));
}

export async function createDeliveryQuote(input: z.infer<typeof quoteInputSchema>, session: string) {
  const db = createAdminClient();
  const results = await Promise.all([
    db.from("settings").select("key,value").in("key", [
      "delivery_module_enabled", "delivery_dynamic_pricing_enabled", "store_temporarily_closed",
      "allow_orders_outside_hours", "closed_message",
    ]),
    db.from("business_hours").select("*"),
  ]);
  const [{ data: rows, error: settingsError }, { data: hours, error: hoursError }] = results;
  if (settingsError || hoursError) throw unavailable();
  const settings = Object.fromEntries((rows ?? []).map((row) => [row.key, row.value]));
  if (!isDynamicPricingEnabled(settings)) {
    throw new QuoteError("PRICING_DISABLED", "La cotización en línea está desactivada.", 404);
  }
  const status = computeOpenStatus(hours ?? [], settings.store_temporarily_closed === true, String(settings.closed_message ?? ""));
  if (settings.store_temporarily_closed === true || (!status.isOpen && settings.allow_orders_outside_hours !== true)) {
    throw new QuoteError("STORE_CLOSED", status.message, 409);
  }
  const [{ data: zoneRows, error: zonesError }, { data: planRow, error: planError }] = await Promise.all([
    db.from("delivery_zones").select("id,name,mode,amount,latitude,longitude,radius_meters").eq("active", true),
    db.from("delivery_rate_plans").select("*").eq("active", true).maybeSingle(),
  ]);
  const zones = z.array(zoneSchema).safeParse(zoneRows);
  if (zonesError || planError || !zones.success) throw unavailable();
  const zone = zones.data.find((row) => row.id === input.zoneId);
  if (input.zoneId && !zone) throw new QuoteError("UNKNOWN_ZONE", "Selecciona un barrio disponible.", 422);

  const point = input.destination;
  const containing = point ? zones.data.filter((row) => zoneCovers(row, point)) : [];
  if (zone?.mode === "BLOCKED" || containing.some((row) => row.mode === "BLOCKED")) {
    throw new QuoteError("ZONE_BLOCKED", "Por ahora no hacemos domicilios a este sector.", 422);
  }

  const details = planDetailsSchema.safeParse(planRow);
  const plan = ratePlanSchema.safeParse(planRow);
  let price: Price | undefined;
  const now = new Date();
  if (zone && zone.mode !== "MANUAL" && point && containing.length === 1 && containing[0].id === zone.id
    && details.success && plan.success) {
    const verified = await lookupDeliveryAddress(input.address, details.data.kitchen_city, details.data.kitchen_department);
    if (verified) {
      const matches = zones.data.filter((row) => zoneCovers(row, verified));
      if (matches.some((row) => row.mode === "BLOCKED")) {
        throw new QuoteError("ZONE_BLOCKED", "Por ahora no hacemos domicilios a este sector.", 422);
      }
      if (matches.length === 1 && matches[0].id === zone.id && distanceBetween(point, verified) <= 100) {
        try {
          const route = await computeDeliveryRoute({
            origin: { latitude: details.data.kitchen_latitude, longitude: details.data.kitchen_longitude },
            destination: verified,
          });
          const result = calculateDeliveryPrice(plan.data, zone, route.distanceMeters, now);
          if (result.status === "QUOTED") price = result;
        } catch (error) {
          if (!(error instanceof GoogleRouteError)) throw error;
        }
      }
    }
  }

  const expiry = new Date(now.getTime() + (plan.success ? plan.data.quote_minutes : 10) * 60000).toISOString();
  const credentials = quoteCredentials(session, input.address);
  const { data, error } = await db.from("delivery_quotes").insert({
    zone_id: zone?.id ?? null,
    rate_plan_id: details.success ? details.data.id : null,
    session_hash: credentials.sessionHash,
    address_hash: credentials.addressHash,
    latitude: point?.latitude ?? null,
    longitude: point?.longitude ?? null,
    kitchen_latitude: details.success ? details.data.kitchen_latitude : null,
    kitchen_longitude: details.success ? details.data.kitchen_longitude : null,
    status: price?.status ?? "MANUAL_REQUIRED",
    fee: price?.fee ?? null,
    breakdown: price?.breakdown ?? null,
    expires_at: expiry,
  }).select("id").single();
  if (error || !data) throw unavailable();

  return {
    status: price?.status ?? "MANUAL_REQUIRED",
    quoteId: data.id as string,
    fee: price?.fee ?? null,
    expiresAt: expiry,
    breakdown: price ? {
      base: price.breakdown.base, timeSurcharge: price.breakdown.timeSurcharge, zoneSurcharge: price.breakdown.zoneSurcharge,
    } : null,
  };
}

export async function loadCheckoutQuote(quoteId: string, credentials: ReturnType<typeof quoteCredentials>) {
  const { data, error } = await createAdminClient().from("delivery_quotes").select("fee,status,expires_at")
    .eq("id", quoteId).eq("session_hash", credentials.sessionHash)
    .eq("address_hash", credentials.addressHash).maybeSingle();
  if (error) throw unavailable();
  if (!data || !["QUOTED", "MANUAL_REQUIRED"].includes(data.status)
    || Date.parse(data.expires_at) <= Date.now()) return null;
  return { fee: data.fee as number | null };
}
