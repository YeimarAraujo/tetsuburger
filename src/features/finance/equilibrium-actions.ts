"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { checkStaff } from "@/features/auth/guard";
import { createClient } from "@/lib/supabase/server";
import { bogotaToday } from "@/lib/bogota";

export async function saveClassification(
  month: string,
  version: string | null,
  input: unknown,
) {
  const staff = await checkStaff();
  if (!staff.ok || !staff.userId) return "Acceso denegado.";
  const parsed = z
    .record(
      z.string().regex(/^[a-zA-Z0-9-]{1,80}$/),
      z.enum(["fixed", "variable"]),
    )
    .safeParse(input);
  if (
    !parsed.success ||
    !z.iso.date().safeParse(month + "-01").success ||
    month > bogotaToday().slice(0, 7)
  )
    return "Verifica el mes y las categorías.";
  const db = await createClient();
  const key = "equilibrium:" + month;
  const row = {
    value: parsed.data,
    is_public: false,
    updated_by: staff.userId,
  };
  const query =
    version === null
      ? db.from("settings").insert({ ...row, key })
      : db
          .from("settings")
          .update(row)
          .eq("key", key)
          .eq("updated_at", version)
          .eq("is_public", false);
  const { data, error } = await query.select("updated_at").maybeSingle();
  if (error?.code === "23505" || (!error && !data))
    return "Otro usuario modificó el período. Recarga antes de guardar.";
  if (error) return "No se pudo guardar la clasificación.";
  revalidatePath("/admin/rentabilidad/equilibrio");
  return null;
}
