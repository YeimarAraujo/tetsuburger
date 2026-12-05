import { driverRoute, requireDriver } from "@/features/delivery/driver-api";

export const GET = driverRoute(async (request) => {
  const { courier, dispatchEnabled } = await requireDriver(request);
  return { ...courier, dispatch_enabled: dispatchEnabled };
});
