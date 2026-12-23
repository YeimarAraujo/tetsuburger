import { z } from "zod";
export const iosModes = ["ios-local","ios-denied","ios-pending","ios-push-error","ios-pwa","ios-native"] as const;
export const iosMode = z.enum(iosModes);
export const iosLabels: Record<z.infer<typeof iosMode>,string> = {
 "ios-local":"iPhone · Avisos locales al recibir eventos · Sin push nativo",
 "ios-denied":"iPhone · Avisos locales desactivados en Ajustes",
 "ios-pending":"iPhone · Falta permitir avisos locales",
 "ios-push-error":"iPhone · Registro APNs/FCM pendiente",
 "ios-pwa":"iPhone · Prioridad a la PWA",
 "ios-native":"iPhone · Push nativo registrado",
};
export function iosLabel(value?: string) {
 const mode = iosMode.safeParse(value);
 return mode.success ? iosLabels[mode.data] : undefined;
}
export const appleWebPattern = 'web:{"endpoint":"https://web.push.apple.com/%';
