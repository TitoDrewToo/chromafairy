"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { captureError } from "../../lib/client-error-capture";
import { buildLayout } from "../../lib/flow-gallery/layout";
import type { CatalogueWork } from "../shop-catalogue";
import type { FlowGalleryController } from "./engine";
import LookCloser from "./look-closer";

type Props = { works: CatalogueWork[]; toolbar: ReactNode; onFail: (reason: string) => void; /** The gallery is genuinely ready: shaders compiled, nearest paintings uploaded, first frame drawn. */ onReady?: () => void };

export default function FlowGallery({ works, toolbar, onFail, onReady }: Props) {
  const layout = useMemo(() => buildLayout(works), [works]);
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const controllerRef = useRef<FlowGalleryController | null>(null);
  const failRef = useRef(onFail);
  const readyRef = useRef(onReady);
  const [tap, setTap] = useState<{ x: number; y: number; key: number } | null>(null);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState({ wing: 0, focus: -1 });
  const [hover, setHover] = useState<{ index: number; x: number; y: number } | null>(null);
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [focusIndex, setFocusIndex] = useState(-1);
  const [piece, setPiece] = useState<{ x: number; y: number } | null>(null);
  const viewRef = useRef(view);
  const openRef = useRef(openIndex);
  const focusRef = useRef(focusIndex);
  useEffect(() => { viewRef.current = view; openRef.current = openIndex; focusRef.current = focusIndex; controllerRef.current?.setInteractive(openIndex === null); controllerRef.current?.setViewing(openIndex ?? -1); });

  useEffect(() => { failRef.current = onFail; readyRef.current = onReady; }, [onFail, onReady]);

  useEffect(() => {
    const canvas = canvasRef.current; const root = rootRef.current;
    if (!canvas || !root) return;
    let cancelled = false;
    const fail = (error: unknown) => {
      if (cancelled) return;
      captureError("shop", "FlowGallery", "init-error", error);
      failRef.current(error instanceof Error ? error.message : "Gallery failed to start");
    };
    import("./engine").then(({ createFlowGallery }) => {
      if (cancelled) return;
      try {
        controllerRef.current = createFlowGallery({
          canvas, root, layout,
          mobile: window.innerWidth < 760 || window.matchMedia("(pointer: coarse)").matches,
          reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          onState: (next) => setView(next), onHover: setHover, onFocus: (index) => { setFocusIndex(index); if (index < 0) setPiece(null); }, onPiece: setPiece, onFail: fail,
          onTap: (at) => setTap({ ...at, key: performance.now() }),
          onReady: () => { setReady(true); readyRef.current?.(); },
        });
      } catch (error) { fail(error); }
    }).catch(fail);
    return () => { cancelled = true; controllerRef.current?.dispose(); controllerRef.current = null; };
  }, [layout]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "Escape" && openRef.current === null && focusRef.current >= 0) { event.preventDefault(); controllerRef.current?.exitFocus(); return; }
      if (openRef.current !== null || (event.target as HTMLElement | null)?.closest("input, textarea, select, [role=dialog]")) return;
      const c = controllerRef.current; if (!c) return;
      const handled = event.key === "ArrowRight" || event.key === "ArrowDown" || event.key === "PageDown" ? (c.step(1), true)
        : event.key === "ArrowLeft" || event.key === "ArrowUp" || event.key === "PageUp" ? (c.step(-1), true)
        : event.key === "Home" ? (c.goToStart(), true) : event.key === "End" ? (c.goToEnd(), true) : false;
      if (handled) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const wing = layout.wings[view.wing];
  const focused = view.focus >= 0 ? layout.hangings[view.focus]?.work : undefined;

  return (
    <div className="cf-fg" data-ready={ready} ref={rootRef} role="region" tabIndex={-1} aria-label="Flow Gallery, a walkable corridor of original paintings">
      <canvas aria-hidden="true" className="cf-fg-canvas" ref={canvasRef} />
      <div aria-hidden="true" className="cf-fg-vignette" />
      {tap && <span aria-hidden="true" className="cf-fg-tap" key={tap.key} onAnimationEnd={() => setTap(null)} style={{ left: tap.x, top: tap.y }} />}
      <div className="cf-fg-top" data-cf-ui>
        <Link className="cf-fg-back" href="/">← Back home</Link>
        {toolbar}
      </div>
      {hover && openIndex === null && hover.index !== focusIndex && <div aria-hidden="true" className="cf-fg-pill" style={{ left: hover.x, top: hover.y }}>Look closer</div>}
      {piece && focusIndex >= 0 && openIndex === null && <button className="cf-fg-piecebtn" onClick={() => setOpenIndex(focusIndex)} style={{ left: piece.x, top: piece.y }} type="button">View piece</button>}
      {!ready && <div className="cf-fg-loading" role="status">Opening the gallery…</div>}
      <button aria-label="Previous piece" className="cf-fg-arrow cf-fg-arrow-prev" onClick={() => controllerRef.current?.step(-1)} type="button">‹</button>
      <button aria-label="Next piece" className="cf-fg-arrow cf-fg-arrow-next" onClick={() => controllerRef.current?.step(1)} type="button">›</button>
      <div className="cf-fg-caption" data-cf-ui>
        <div className="cf-fg-piece" aria-live="polite">{focused ? `${focused.title} · ${focused.year}` : " "}</div>
        <div className="cf-fg-walking">
          <span>You are walking through · <strong>{wing?.name}</strong></span>
        </div>
        <div className="cf-fg-hint"><span className="cf-fg-hint-mouse">Scroll or drag to walk · hover a painting, click to move in</span><span className="cf-fg-hint-touch">Swipe to walk · tap a painting to move in</span></div>
      </div>
      {openIndex !== null && layout.hangings[openIndex] && <LookCloser onClose={() => setOpenIndex(null)} restoreFocus={() => rootRef.current?.focus()} work={layout.hangings[openIndex].work} />}
      <nav aria-label="All works (gallery list)" className="cf-sr-only">
        <h2>Works in the gallery</h2>
        {layout.wings.map((w) => (
          <section key={w.index}>
            <h3>{w.name}</h3>
            <ul>{w.works.map((work) => <li key={work.id}><Link href={`/shop/${work.slug}`}>{work.title}, {work.year}, {work.status}</Link></li>)}</ul>
          </section>
        ))}
      </nav>
    </div>
  );
}
