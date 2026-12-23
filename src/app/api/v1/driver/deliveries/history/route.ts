import { DriverApiError, driverRoute, listDriverDeliveries, requireDriver } from "@/features/delivery/driver-api";
import { historyFilters, legacyPage } from "@/features/delivery/history-page";

export const GET = driverRoute(async (request) => {
  const params = new URL(request.url).searchParams;
  if (!params.has("page")) return listDriverDeliveries(request, "COMPLETED");
  const filter = historyFilters(params);
  if (!filter) throw new DriverApiError(400, "INVALID_INPUT", "Revisa los filtros de historial.");
  const context = await requireDriver(request);
  const {data,error} = await context.db.rpc("driver_history_page", {
    p_courier:context.courier.id, p_page:filter.page, p_search:filter.search, p_state:filter.state, p_day:filter.day
  });
  if (!error) return data;
  if (error.code !== "PGRST202") throw error;
  return legacyPage(await listDriverDeliveries(request,"COMPLETED",context),filter);
});
