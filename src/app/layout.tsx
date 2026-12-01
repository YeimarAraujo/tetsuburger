import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, Anton } from "next/font/google";
import { Toaster } from "sonner";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { TooltipProvider } from "@/components/ui/tooltip";
import { isProductionDeployment, getSiteUrl } from "@/lib/site-url";
import { getSiteAppearance } from "@/lib/site-appearance";
import { SiteAppearanceProvider } from "@/components/site-appearance-provider";

import "./globals.css";

const siteUrl = getSiteUrl();
const siteName = "Tetsu Burger";

const description =
  "Disfruta hamburguesas a la plancha, perros calientes, papas y combos en Valledupar. Pide a domicilio o recoge tu pedido en Tetsu Burger.";

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  display: "swap",
});

const anton = Anton({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-anton",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),

  title: {
    default: "TETSU BURGER | Hamburguesas en Valledupar",
    template: "%s | TETSU BURGER",
  },

  description,

  applicationName: siteName,

  alternates: {
    canonical: "/",
  },

  openGraph: {
    type: "website",
    locale: "es_CO",
    url: "/",
    siteName,
    title: "TETSU BURGER | Hamburguesas en Valledupar",
    description,
  },

  twitter: {
    card: "summary_large_image",
    title: "TETSU BURGER | Hamburguesas en Valledupar",
    description,
  },

  robots: isProductionDeployment()
    ? {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-image-preview": "large",
        "max-snippet": -1,
        "max-video-preview": -1,
      },
    }
    : {
      index: false,
      follow: false,
    },

  icons: {
    icon: [
      {
        url: "/favicon.ico",
        sizes: "48x48",
        type: "image/x-icon",
      },
      {
        url: "/icons/tab-icon.png",
        type: "image/png",
        sizes: "256x256",
      },
    ],

    shortcut: "/favicon.ico",
    apple: "/apple-touch-icon.png",
  },

  appleWebApp: {
    capable: true,
    title: siteName,
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ef5c10",
};

const websiteSchema = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  "@id": `${siteUrl.replace(/\/$/, "")}/#website`,
  name: siteName,
  alternateName: "TETSU BURGER",
  url: siteUrl,
  description,
  inLanguage: "es-CO",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const appearance = await getSiteAppearance();

  return (
    <html
      lang="es-CO"
      className={`${jakarta.variable} ${anton.variable}`}
    >
      <body>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(websiteSchema)
              .replace(/</g, "\\u003c"),
          }}
        />

        <SiteAppearanceProvider value={appearance}>
          <TooltipProvider delayDuration={150}>
            {children}
            <Toaster richColors position="top-center" />
            <Analytics />
            <SpeedInsights />
          </TooltipProvider>
        </SiteAppearanceProvider>
      </body>
    </html>
  );
}