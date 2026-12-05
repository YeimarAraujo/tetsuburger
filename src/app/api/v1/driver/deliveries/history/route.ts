import { driverRoute, listDriverDeliveries } from "@/features/delivery/driver-api";

export const GET = driverRoute(async (request) => listDriverDeliveries(request, "COMPLETED"));
