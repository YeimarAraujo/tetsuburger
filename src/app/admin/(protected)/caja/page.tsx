import {bogotaToday} from "@/lib/bogota";
import {getLiquidity} from "@/features/finance/queries";
import { createClient } from "@/lib/supabase/server";
import { CajaManager, type CajaRow } from "@/components/admin/caja-manager";
import { PageHeader } from "@/components/admin/page-header";
import type { SocioMovRow } from "@/components/admin/caja-socios-card";

export const metadata = {
  title: "Caja y Pagos · TETSU BURGER Admin",
};

export const dynamic = "force-dynamic";

export default async function CajaPage() {
  const supabase = await createClient();

  const rows: CajaRow[] = [];
  let lastId: string | undefined;
  // El límite por consulta de Supabase no debe recortar el saldo histórico.
  while (true) {
    let query = supabase.from("caja_movements")
      .select("id, movement_date, tipo, metodo, bolsillo, amount, description, fuente, created_at, ref_type")
      .order("id").limit(500);
    if (lastId) query = query.gt("id", lastId);
    const { data, error } = await query;
    if (error) throw new Error("No se pudo cargar el historial completo de caja.");
    if (!data.length) break;
    for (const row of data) {
      rows.push({ ...row, bolsillo: row.bolsillo ?? "GANANCIA", amount: Number(row.amount) });
    }
    lastId = data[data.length - 1].id;
  }
  rows.sort((a, b) => b.movement_date.localeCompare(a.movement_date) ||
    b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));

  const today=bogotaToday();
  const flow=await getLiquidity(today,today,today,rows);
  const { data: socios, error: sociosError } = await supabase.from("caja_socios")
    .select("id, nombre").eq("activo", true).order("nombre");
  if (sociosError) throw new Error("No se pudo cargar el directorio de socios.");

  const socioMovs: SocioMovRow[] = [];
  let lastSocioMovementId: string | undefined;
  while (true) {
    let query = supabase.from("caja_socio_movimientos")
      .select("id, socio_id, tipo, movement_date, amount, metodo, bolsillo, description, created_at")
      .order("id").limit(500);
    if (lastSocioMovementId) query = query.gt("id", lastSocioMovementId);
    const { data, error } = await query;
    if (error) throw new Error("No se pudo cargar el historial completo de socios.");
    if (!data.length) break;
    for (const movement of data) socioMovs.push({ ...movement, amount: Number(movement.amount) });
    lastSocioMovementId = data[data.length - 1].id;
  }
  socioMovs.sort((a, b) => b.movement_date.localeCompare(a.movement_date) ||
    b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 lg:p-6">
      <PageHeader
        title="Caja y Pagos"
        description=" "
      />

      <CajaManager flow={flow} rows={rows} socios={socios} socioMovs={socioMovs} />
    </div>
  );
}
