import { categoryLabel, purchaseFields, summarizePurchases } from "@/features/finance/purchases";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { bogotaDate, csvText } from "@/lib/csv";
import { bogotaToday } from "@/lib/bogota";
import { getCogsForOrders, sumCogs } from "@/features/finance/cogs";
import { fetchExpenses } from "@/features/finance/expenses";
import { readPages, getLiquidity } from "@/features/finance/queries";
import { labels } from "@/features/finance/liquidity";
import { addDays, splitExpenses } from "@/lib/sales-analytics";
import { splitOrderPayment } from "@/lib/payments";

import { z } from "zod";
const money = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");

/**
 * CSV de Finanzas con la misma fórmula que la pantalla:
 * utilidad = ventas entregadas − costo de lo vendido − gastos operativos.
 * Las compras de materia prima y los empaques se listan como referencia
 * (ya están dentro del costo de lo vendido).
 */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return new NextResponse("No autorizado", { status: 401 });

  const params = request.nextUrl.searchParams;
  const today = bogotaToday();
  const dates = z.object({ from: z.iso.date(), to: z.iso.date() }).safeParse({
    from: params.get("from") ?? addDays(today, -29), to: params.get("to") ?? today,
  });
  if (!dates.success || dates.data.from > dates.data.to || dates.data.to > today) {
    return new NextResponse("Período inválido", { status: 400 });
  }
  const { from, to } = dates.data;

  const [orders, expenses, production, flow] = await Promise.all([
    readPages((start, end) => supabase
      .from("orders")
      .select("id, order_number, customer_name, subtotal, final_adjustment, payment_method, transfer_amount, created_at")
      .eq("status", "ENTREGADO")
      .gte("created_at", `${from}T00:00:00-05:00`)
      .lt("created_at", `${addDays(to, 1)}T00:00:00-05:00`)
      .order("created_at").order("id").range(start, end)),
    fetchExpenses(supabase, from, to),
    readPages((start, end) => supabase
      .from("production_records")
      .select(`${purchaseFields}, item:inventory_items(name)` as const)
      .gte("record_date", from)
      .lte("record_date", to)
      .order("record_date").order("id").range(start, end)),
    getLiquidity(from, to, today),
  ]);

  const delivered = orders ?? [];
  const { map: cogsByOrder } = await getCogsForOrders(delivered.map((o) => o.id));
  const cogsTotal = sumCogs(cogsByOrder);
  const { operating, includedInCost } = splitExpenses(expenses);

  const lines: string[] = [];
  let totalSales = 0;
  let totalCash = 0;
  let totalTransfer = 0;

  lines.push("=== VENTAS ENTREGADAS (productos, sin domicilios) ===");
  lines.push(["#", "Fecha", "Cliente", "Pago", "Subtotal", "Total neto", "Costo de lo vendido", "Efectivo", "Transferencia"].join(";"));
  for (const o of delivered) {
    const sub = Number(o.subtotal);
    const net = sub - Number(o.final_adjustment ?? 0);
    // Desglose por canal de la venta neta (en pagos mixtos, la transferencia va primero).
    const split = splitOrderPayment(o);
    totalSales += net;
    totalCash += split.efectivo;
    totalTransfer += split.transferencia;
    lines.push([
      String(o.order_number),
      bogotaDate(o.created_at),
      csvText(o.customer_name ?? ""),
      o.payment_method ?? "EFECTIVO",
      money(sub),
      money(net),
      money(cogsByOrder.get(o.id) ?? 0),
      money(split.efectivo),
      money(split.transferencia),
    ].join(";"));
  }
  lines.push(
    ["", "", "", "", "TOTAL", money(totalSales), money(cogsTotal), money(totalCash), money(totalTransfer)].join(";")
  );
  lines.push("");

  lines.push("=== GASTOS ===");
  lines.push(["Fecha", "Categoría", "Concepto", "Valor", "Tipo"].join(";"));
  for (const e of expenses) {
    lines.push([
      e.expense_date,
      csvText(e.category?.name ?? ""),
      csvText(e.concept),
      money(e.amount),
      e.includedInProductCost ? "Incluido en el costo de lo vendido" : "Operativo",
    ].join(";"));
  }
  lines.push(["", "", "TOTAL GASTOS OPERATIVOS", money(operating), ""].join(";"));
  if (includedInCost > 0) {
    lines.push(["", "", "Empaques (ya en el costo de lo vendido)", money(includedInCost), ""].join(";"));
  }
  lines.push("");

  let totalProduction = 0;
  lines.push("=== COMPRAS DE PRODUCCIÓN ===");
  lines.push(["Fecha", "Insumo", "Descripción", "Costo total", "Categoría"].join(";"));
  for (const p of production ?? []) {
    const cost = Number(p.total_cost);
    totalProduction += cost;
    const item = (p.item as unknown as { name?: string } | null)?.name ?? "";
    lines.push([p.record_date, csvText(item), csvText(p.description ?? ""), money(cost), categoryLabel(p.purchase_category)].join(";"));
  }
  lines.push(["", "", "TOTAL COMPRAS", money(totalProduction)].join(";"));
  lines.push("");

  const breakdown = summarizePurchases(production);
  lines.push("Alimentos antes de ajustes;" + money(breakdown.food), "Empaques;" + money(breakdown.packaging),
    "Desechables;" + money(breakdown.disposable), "Otros;" + money(breakdown.other), "Sin clasificar;" + money(breakdown.pending));
  const netProfit = totalSales - cogsTotal - operating;
  lines.push("=== RESUMEN ===");
  lines.push(["Ventas entregadas (sin domicilios)", money(totalSales)].join(";"));
  lines.push(["(-) Costo de lo vendido", money(cogsTotal)].join(";"));
  lines.push(["(-) Gastos operativos", money(operating)].join(";"));
  lines.push(["UTILIDAD OPERATIVA REGISTRADA", money(netProfit)].join(";"));
  lines.push(["Las compras de materia prima y los empaques ya están dentro del costo de lo vendido.", ""].join(";"));

  lines.push("", "=== FLUJO DE EFECTIVO ===", "Concepto;Entradas;Salidas");
  for (const row of flow.groups) {
    lines.push([labels[row.key], money(row.incoming), money(row.outgoing)].join(";"));
  }
  lines.push("Saldo inicial;" + money(flow.opening), "Flujo neto;" + money(flow.change),
    "Saldo final;" + money(flow.closing));

  const csv = "﻿" + lines.join("\r\n");

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="finanzas_${from}_${to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
