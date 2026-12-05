"use server";

import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkStaff } from "@/features/auth/guard";
import { bogotaToday } from "@/lib/bogota";
import { revalidatePath } from "next/cache";

export interface ActionResult {
  error?: string;
  success?: boolean;
  closing_date?: string;
}

const closingDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida");
const closingIdSchema = z.string().uuid("ID inválido");

async function assertAuth(): Promise<string | null> {
  const check = await checkStaff();
  return check.ok ? null : check.error ?? "No autorizado";
}

/**
 * Cierra el día: calcula totales de pedidos + gastos y crea un registro
 * inmutable en daily_closings.
 */
export async function closeDay(date: string): Promise<ActionResult> {
  const staff = await checkStaff();
  if (!staff.ok) return { error: staff.error };

  const dateParsed = closingDateSchema.safeParse(date);
  const parsedDay = new Date(`${date}T12:00:00Z`);
  if (!dateParsed.success || !Number.isFinite(parsedDay.getTime()) ||
      parsedDay.toISOString().slice(0, 10) !== date || date > bogotaToday()) {
    return { error: "Fecha inválida" };
  }

  const { error } = await createAdminClient().rpc("close_operating_day", { p_day: date, p_actor: staff.userId });
  if (error) return { error: error.code === "23505" ? "Ya existe un cierre para esta fecha" : "No se pudo crear el cierre: " + error.message };

  revalidatePath("/admin/cierres");
  revalidatePath("/admin/domiciliarios");
  revalidatePath("/admin");
  return { success: true, closing_date: date };
}

export async function deleteClosing(id: string): Promise<ActionResult> {
  const authError = await assertAuth();
  if (authError) return { error: authError };

  const idParsed = closingIdSchema.safeParse(id);
  if (!idParsed.success) {
    return { error: "ID inválido" };
  }

  const admin = createAdminClient();
  const { error } = await admin.from("daily_closings").delete().eq("id", id);
  if (error) return { error: "No se pudo eliminar: " + error.message };

  revalidatePath("/admin/cierres");
  revalidatePath("/admin");
  return {};
}
