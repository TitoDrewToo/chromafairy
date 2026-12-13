"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import ShopCatalogue, { type CatalogueWork } from "./shop-catalogue";
import "../app/shop/flow-gallery.css";
import { holdSplash, waitForViewportImages } from "../lib/splash-readiness";

type View = "gallery" | "grid";
const STORAGE_KEY = "cf-shop-view";

const FlowGallery = dynamic(() => import("./flow-gallery/flow-gallery"), {
  ssr: false,
  loading: () => <div className="cf-fg cf-fg-loading-shell"><div className="cf-fg-loading" role="status">Opening the gallery…</div></div>,
});

function hasWebGL() {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch { return false; }
}

function ViewToggle({ view, onChange, galleryEnabled, tone }: { view: View; onChange: (view: View) => void; galleryEnabled: boolean; tone: "light" | "dark" }) {
  return (
    <div aria-label="Shop view" className="cf-view-toggle" data-tone={tone} role="group">
      <button aria-pressed={view === "gallery"} disabled={!galleryEnabled} onClick={() => onChange("gallery")} title={galleryEnabled ? undefined : "The gallery isn't available on this device"} type="button">Gallery</button>
      <span aria-hidden="true" className="cf-view-toggle-dot">·</span>
      <button aria-pressed={view === "grid"} onClick={() => onChange("grid")} type="button">Grid</button>
    </div>
  );
}

export default function ShopView({ works }: { works: CatalogueWork[] }) {
  const [view, setView] = useState<View | null>(null); // null until the client decides (server renders the grid)
  const [galleryEnabled, setGalleryEnabled] = useState(true);
  const gridRef = useRef<HTMLDivElement>(null);
  // The splash stays up until the chosen view is genuinely ready: the gallery's first frame (shaders compiled,
  // nearest paintings uploaded) or the grid's first images. Unmounting releases it.
  const releaseSplash = useRef<(() => void) | null>(null);
  useEffect(() => {
    releaseSplash.current = holdSplash("shop-view");
    return () => { releaseSplash.current?.(); releaseSplash.current = null; };
  }, []);
  const markReady = useCallback(() => { releaseSplash.current?.(); }, []);
  useEffect(() => {
    if (view !== "grid") return;
    let active = true;
    // wait a frame so the grid is laid out, then for the images it shows in the viewport
    const frame = window.requestAnimationFrame(() => { void waitForViewportImages(gridRef.current ?? document).then(() => { if (active) markReady(); }); });
    return () => { active = false; window.cancelAnimationFrame(frame); };
  }, [view, markReady]);

  useEffect(() => {
    const supported = hasWebGL() && works.length > 0;
    setGalleryEnabled(supported);
    let stored: string | null = null;
    try { stored = window.localStorage.getItem(STORAGE_KEY); } catch { /* storage blocked */ }
    const param = new URLSearchParams(window.location.search).get("view");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const explicit = param === "gallery" || param === "grid" ? param : stored === "gallery" || stored === "grid" ? stored : null;
    // Default: Gallery for everyone, except reduced motion (Grid unless the visitor explicitly chose Gallery).
    const wanted: View = explicit ?? (reduced ? "grid" : "gallery");
    setView(wanted === "gallery" && !supported ? "grid" : wanted);
  }, [works.length]);

  const choose = useCallback((next: View) => {
    setView(next);
    try { window.localStorage.setItem(STORAGE_KEY, next); } catch { /* storage blocked */ }
    const url = new URL(window.location.href);
    if (url.searchParams.has("view")) { url.searchParams.delete("view"); window.history.replaceState(null, "", url); }
  }, []);

  const failGallery = useCallback(() => { setGalleryEnabled(false); setView("grid"); }, []);

  useEffect(() => {
    if (view !== "gallery") return;
    const root = document.documentElement; root.classList.add("cf-gallery-active");
    const hidden = Array.from(document.querySelectorAll<HTMLElement>(".shop-header, .shop-intro, .shop-footer"));
    hidden.forEach((el) => el.setAttribute("inert", ""));
    return () => { root.classList.remove("cf-gallery-active"); hidden.forEach((el) => el.removeAttribute("inert")); };
  }, [view]);

  if (view === "gallery") {
    return <FlowGallery onFail={failGallery} onReady={markReady} toolbar={<ViewToggle galleryEnabled={galleryEnabled} onChange={choose} tone="dark" view="gallery" />} works={works} />;
  }
  return (
    <div className={view === null ? "cf-view-pending" : undefined} ref={gridRef}>
      {view !== null && <div className="cf-view-bar"><ViewToggle galleryEnabled={galleryEnabled} onChange={choose} tone="light" view="grid" /></div>}
      <ShopCatalogue works={works} />
    </div>
  );
}
