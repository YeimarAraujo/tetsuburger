import { z } from "zod";
import { nowInBogota } from "../../lib/business-hours";

const pesos = z.number().int().min(0).max(1_000_000);
const meters = z.number().int().min(0).max(100_000);
const minute = z.number().int().min(0).max(1439);

export const timeRuleSchema = z.object({
  start: minute,
  end: minute,
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  surcharge: pesos,
  priority: z.number().int().min(0).max(100).default(0),
  active: z.boolean().default(true),
}).refine((rule) => rule.start !== rule.end, "La franja debe tener hora de inicio y fin diferentes");

type TimeRule = z.infer<typeof timeRuleSchema>;

function ruleMatches(rule: TimeRule, minuteOfDay: number, day: number) {
  if (!rule.active) return false;
  if (rule.start < rule.end) {
    return rule.days.includes(day) && minuteOfDay >= rule.start && minuteOfDay < rule.end;
  }
  return (rule.days.includes(day) && minuteOfDay >= rule.start)
    || (rule.days.includes((day + 6) % 7) && minuteOfDay < rule.end);
}

export const timeRulesSchema = z.array(timeRuleSchema).max(24).superRefine((rules, context) => {
  for (let day = 0; day < 7; day += 1) {
    for (let minuteOfDay = 0; minuteOfDay < 1440; minuteOfDay += 1) {
      const priorities = new Set<number>();
      for (const rule of rules) {
        if (!ruleMatches(rule, minuteOfDay, day)) continue;
        if (priorities.has(rule.priority)) {
          context.addIssue({ code: "custom", message: "Las franjas superpuestas deben tener prioridades diferentes" });
          return;
        }
        priorities.add(rule.priority);
      }
    }
  }
});

export const ratePlanSchema = z.object({
  base_fee: pesos.min(1),
  included_meters: meters,
  step_meters: meters.min(1),
  step_fee: pesos,
  maximum_meters: meters.min(1),
  rounding_step: pesos.min(1),
  quote_minutes: z.number().int().min(1).max(60),
  time_rules: timeRulesSchema,
}).superRefine((plan, context) => {
  const maximumFee = plan.base_fee
    + Math.ceil(Math.max(0, plan.maximum_meters - plan.included_meters) / plan.step_meters) * plan.step_fee;
  if (plan.maximum_meters < plan.included_meters || maximumFee > 1_000_000) {
    context.addIssue({ code: "custom", message: "Revisa la cobertura y el precio máximo" });
  }
});

export type RatePlan = z.infer<typeof ratePlanSchema>;

export const zoneModeSchema = z.enum(["NORMAL", "SURCHARGE", "FIXED", "MANUAL", "BLOCKED"]);
type Zone = { mode: z.infer<typeof zoneModeSchema>; amount: number };

export function calculateDeliveryPrice(plan: RatePlan, zone: Zone, distance: number, now: Date) {
  if (zone.mode === "BLOCKED") return { status: "BLOCKED" as const };
  if (zone.mode === "MANUAL" || !meters.safeParse(distance).success || distance > plan.maximum_meters) {
    return { status: "MANUAL_REQUIRED" as const };
  }
  const { dayOfWeek, time } = nowInBogota(now);
  const [hour, minutes] = time.split(":").map(Number);
  const timeRule = plan.time_rules.filter((rule) => ruleMatches(rule, hour * 60 + minutes, dayOfWeek))
    .sort((first, second) => second.priority - first.priority)[0];
  const increments = Math.ceil(Math.max(0, distance - plan.included_meters) / plan.step_meters);
  const base = zone.mode === "FIXED" ? zone.amount : plan.base_fee + increments * plan.step_fee;
  const timeSurcharge = timeRule?.surcharge ?? 0;
  const zoneSurcharge = zone.mode === "SURCHARGE" ? zone.amount : 0;
  const fee = Math.ceil((base + timeSurcharge + zoneSurcharge) / plan.rounding_step) * plan.rounding_step;
  if (fee > 1_000_000) return { status: "MANUAL_REQUIRED" as const };
  return { status: "QUOTED" as const, fee, breakdown: { base, timeSurcharge, zoneSurcharge, timeRule: timeRule ?? null } };
}
