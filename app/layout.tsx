import type { Metadata } from "next";
import GlobalPageTransition from "../components/global-page-transition";
import ClientErrorMonitor from "../components/client-error-monitor";
import PageViewTracker from "../components/page-view-tracker";
import { FAIRY_LOGO_LIGHT } from "../lib/brand";
import { absoluteUrl, SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "../lib/site";
import { fontVariables } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Chroma Fairy", template: "%s · Chroma Fairy" },
  description: SITE_DESCRIPTION,
  alternates: { canonical: SITE_URL },
  openGraph: { type: "website", siteName: SITE_NAME, title: "Chroma Fairy", description: SITE_DESCRIPTION, url: SITE_URL, images: [{ url: absoluteUrl("/fairy-logo-option-v2.png"), alt: "Chroma Fairy" }] },
  twitter: { card: "summary_large_image", title: "Chroma Fairy", description: SITE_DESCRIPTION, images: [absoluteUrl("/fairy-logo-option-v2.png")] },
  robots: { index: true, follow: true },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html className={fontVariables} lang="en">
      <head>
        {/* the splash logo is on screen from the first paint on every page */}
        <link rel="preload" as="image" href={FAIRY_LOGO_LIGHT} type="image/webp" fetchPriority="high" />
      </head>
      <body><ClientErrorMonitor /><PageViewTracker /><GlobalPageTransition>{children}</GlobalPageTransition></body>
    </html>
  );
}
