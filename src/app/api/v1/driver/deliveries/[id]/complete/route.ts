import { changeDriverDelivery, driverRoute } from "@/features/delivery/driver-api";

export const POST = driverRoute(async (request, context: RouteContext<"/api/v1/driver/deliveries/[id]/complete">) =>
  changeDriverDelivery(request, (await context.params).id, true));
