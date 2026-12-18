import { z } from "zod";
// Restrict outgoing requests to known Web Push gateways.
export const subscription = z.object({
  endpoint: z
    .string()
    .max(2500)
    .regex(
      /^https:\/\/(?:web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)\/[A-Za-z0-9_:/.-]+$/,
    ),
  keys: z.object({
    auth: z.string().regex(/^[\w-]{22}$/),
    p256dh: z.string().regex(/^[\w-]{87}$/),
  }),
});
