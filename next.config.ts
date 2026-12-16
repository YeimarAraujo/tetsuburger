import type { NextConfig } from "next";

/**
 * CSP en modo Report-Only: no bloquea nada todavía, solo reporta violaciones
 * a /api/csp-report. Cuando el reporte esté limpio se puede pasar a
 * `Content-Security-Policy` (acción manual).
 *
 * `'unsafe-inline'` y `'unsafe-eval'` siguen siendo necesarios por los scripts
 * inline de Next y el runtime de desarrollo; un nonce rompería el ISR.
 */
function csp(withMaps = false) {
  const mapScripts = withMaps ? " https://maps.googleapis.com https://maps.gstatic.com" : "";
  const mapResources = withMaps ? `${mapScripts} https://mapsresources-pa.googleapis.com` : "";
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com https://va.vercel-scripts.com${mapScripts}`,
    `style-src 'self' 'unsafe-inline'${withMaps ? " https://fonts.googleapis.com" : ""}`,
    `img-src 'self' data: blob: https://tile.openstreetmap.org https://*.supabase.co${mapResources}`,
    `font-src 'self' data:${withMaps ? " https://fonts.gstatic.com" : ""}`,
    `connect-src 'self' https://*.supabase.co wss://*.supabase.co https://challenges.cloudflare.com https://vitals.vercel-insights.com https://va.vercel-scripts.com${mapResources}${withMaps ? " https://csi.gstatic.com" : ""}`,
    "frame-src https://challenges.cloudflare.com",
    ...(withMaps ? ["worker-src 'self' blob:"] : []),
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    "upgrade-insecure-requests",
    "report-uri /api/csp-report",
  ].join("; ");
}

const mapHeaders = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
  ? [{ key: "Content-Security-Policy-Report-Only", value: csp(true) }]
  : [];

const securityHeaders = [
  { key: "Content-Security-Policy-Report-Only", value: csp() },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    // La única action que recibe archivos es createProduct/updateProduct:
    // acepta imágenes de hasta 1 MB + campos del formulario.
    serverActions: {
      bodySizeLimit: "2mb",
    },
  },
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
      {
        source: "/reparto",
        headers: [{ key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" }],
      },
      {
        source: "/checkout",
        headers: [
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
          ...mapHeaders,
        ],
      },
      ...(mapHeaders.length ? [{ source: "/admin/domiciliarios/tarifas", headers: mapHeaders }] : []),
    ];
  },
};

export default nextConfig;
