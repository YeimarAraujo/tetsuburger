import { driverRoute, listDriverDeliveries } from "@/features/delivery/driver-api";

export const GET = driverRoute(async (request) => (await listDriverDeliveries(request, "ASSIGNED"))[0] ?? null);
