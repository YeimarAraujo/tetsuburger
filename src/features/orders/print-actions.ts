"use server";
import { dedicationSchema, type Entry, type Dedication } from "./dedication";

import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

async function printOperator() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select("roles(name)")
    .eq("id", user.id)
    .maybeSingle();
  const role = (data as unknown as { roles?: { name?: string } } | null)?.roles
    ?.name;
  return !error && (role === "ADMIN" || role === "OPERADOR") ? user.id : null;
}

function productionOnly() {
  return (
    process.env.NODE_ENV !== "development" &&
    (!process.env.VERCEL_ENV || process.env.VERCEL_ENV === "production")
  );
}

const uuid = z.string().uuid();
const documentSchema = z.enum(["customer", "internal"]);
const inputSchema = z
  .object({
    orderId: uuid,
    requestId: uuid,
    copyOf: uuid.nullable(),
    document: documentSchema.default("customer"),
  })
  .strict();
const resultSchema = z.object({
  id: uuid,
  status: z.enum([
    "queued",
    "dispatching",
    "sent",
    "confirmed",
    "failed",
    "unknown",
    "cancelled",
  ]),
});

export async function enqueueKitchenPrint(input: unknown) {
  if (!productionOnly())
    return {
      error:
        "La cola real está deshabilitada en este entorno. Usa el ensayo local.",
    };
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { error: "Solicitud inválida." };
  const actor = await printOperator();
  if (!actor) return { error: "No autorizado." };
  if (!/^[a-f0-9]{64}$/.test(process.env.TETSU_PRINT_TOKEN_SHA256 ?? "")) {
    return { error: "Tetsu Print aún no está configurado." };
  }
  const { orderId, requestId, copyOf, document } = parsed.data;
  try {
    const { data, error } = await createAdminClient().rpc(
      "print_enqueue_document",
      {
        p_order: orderId,
        p_request: requestId,
        p_actor: actor,
        p_copy: copyOf !== null,
        p_expected: copyOf,
        p_document: document,
      },
    );
    const result = resultSchema.safeParse(data);
    if (error || !result.success)
      return {
        error:
          "No se pudo encolar. Verifica el pedido y los límites de reimpresión.",
      };
    return { job: result.data };
  } catch {
    return { error: "Servicio de impresión no disponible." };
  }
}

export async function kitchenPrintStatus(
  orderId: unknown,
  document: unknown = "customer",
) {
  if (!productionOnly())
    return { error: "La cola real está deshabilitada en este entorno." };
  const id = uuid.safeParse(orderId);
  const type = documentSchema.safeParse(document);
  if (!id.success || !type.success)
    return { error: "Pedido o documento inválido." };
  if (!(await printOperator())) return { error: "No autorizado." };
  try {
    const admin = createAdminClient();
    const { error: maintenanceError } = await admin.rpc("print_maintain");
    if (maintenanceError) return { error: "Cola no disponible." };
    const { data, error } = await admin
      .from("print_jobs")
      .select("id,status")
      .eq("order_id", id.data)
      .eq("document_type", type.data)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) return { error: "Cola no disponible." };
    if (!data) return { job: null };
    const result = resultSchema.safeParse(data);
    return result.success
      ? { job: result.data }
      : { error: "Estado no disponible." };
  } catch {
    return { error: "Cola no disponible." };
  }
}

export async function listDedications(ids: string[]) {
  if (
    !z.array(uuid).max(500).safeParse(ids).success ||
    !(await printOperator())
  )
    return null;
  const { data, error } = await createAdminClient().rpc("dedication_list", {
    p_ids: ids,
  });
  return error ? null : (data as Entry[]);
}
export async function saveDedication(
  order: string,
  revision: string | null,
  content: Dedication | null,
) {
  const parsed = dedicationSchema.nullable().safeParse(content);
  if (
    !uuid.safeParse(order).success ||
    !uuid.nullable().safeParse(revision).success ||
    !parsed.success ||
    !(await printOperator())
  )
    return { error: "Revisa los datos y tus permisos." };
  const { data, error } = await createAdminClient().rpc("dedication_save", {
    p_order: order,
    p_revision: revision,
    p_content: parsed.data,
  });
  if (error)
    return {
      error:
        error.code === "40001"
          ? "La dedicatoria cambió. Cierra y vuelve a abrir."
          : error.code === "55006"
            ? "Espera a que termine la impresión."
            : "No se pudo guardar la dedicatoria.",
    };
  return { revision: data as string | null };
}
export async function printDedication(
  order: string,
  revision: string,
  expected: string | null,
) {
  if (!productionOnly())
    return "La impresión real solo está disponible en producción.";
  const actor = await printOperator();
  if (
    !actor ||
    !uuid.safeParse(order).success ||
    !uuid.safeParse(revision).success ||
    !uuid.nullable().safeParse(expected).success
  )
    return "Solicitud no autorizada.";
  if (!/^[a-f0-9]{64}$/.test(process.env.TETSU_PRINT_TOKEN_SHA256 ?? ""))
    return "TetsuPrint no está configurado.";
  const { data, error } = await createAdminClient().rpc("dedication_enqueue", {
    p_order: order,
    p_revision: revision,
    p_actor: actor,
    p_request: crypto.randomUUID(),
    p_expected: expected,
  });
  return error || !resultSchema.safeParse(data).success
    ? "No se pudo imprimir. Revisa el estado del pedido y el límite de copias."
    : null;
}
