import localFont from "next/font/local";

// Self-hosted fonts (next/font/local; files from Fontsource, OFL-1.1, latin subset). They replace the render-blocking
// Google Fonts stylesheet. next/font gives each family a generated name, so styles use the CSS variables below
// (var(--font-jost) etc.), which carry that name plus a metric-matched fallback. The Flow Gallery canvas text
// reads the same variables (components/flow-gallery/engine.ts).

export const cormorant = localFont({
  src: [
    { path: "./fonts/cormorant-garamond-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/cormorant-garamond-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./fonts/cormorant-garamond-latin-600-normal.woff2", weight: "600", style: "normal" },
    { path: "./fonts/cormorant-garamond-latin-400-italic.woff2", weight: "400", style: "italic" },
  ],
  variable: "--font-cormorant",
  display: "swap",
  fallback: ["Georgia", "serif"],
  adjustFontFallback: "Times New Roman",
});

export const jost = localFont({
  src: [
    { path: "./fonts/jost-latin-300-normal.woff2", weight: "300", style: "normal" },
    { path: "./fonts/jost-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/jost-latin-500-normal.woff2", weight: "500", style: "normal" },
  ],
  variable: "--font-jost",
  display: "swap",
  fallback: ["system-ui", "sans-serif"],
  adjustFontFallback: "Arial",
});

// Script faces: only a few headings use them, so they are not preloaded on every page.
export const sacramento = localFont({
  src: [{ path: "./fonts/sacramento-latin-400-normal.woff2", weight: "400", style: "normal" }],
  variable: "--font-sacramento",
  display: "swap",
  fallback: ["cursive"],
  preload: false,
  adjustFontFallback: false,
});

export const windsong = localFont({
  src: [
    { path: "./fonts/windsong-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/windsong-latin-500-normal.woff2", weight: "500", style: "normal" },
  ],
  variable: "--font-windsong",
  display: "swap",
  fallback: ["cursive"],
  preload: false,
  adjustFontFallback: false,
});

export const fontVariables = [cormorant.variable, jost.variable, sacramento.variable, windsong.variable].join(" ");
