"use client";

import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import AnimatedFairy from "./animated-fairy";
import HomeAudio from "./home-audio";
import { pendingSplashHolds, subscribeSplashHolds, waitForViewportImages } from "../lib/splash-readiness";

type BufferPhase = "loading" | "leaving" | "ready";

const BUFFER_MIN_MS = 1200;
const BUFFER_READY_FADE_MS = 520;
/** After this long, a soft "Still loading…" line appears under the fairy. */
const BUFFER_SLOW_MS = 4000;
/** Fail-safe: never cover the page longer than this. */
const BUFFER_MAX_MS = 10000;
const ROUTE_TRANSITION_MS = 480;

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Waits until the page is ready: every splash hold released (lib/splash-readiness.ts: the home background and
 * audio, the shop's gallery or grid, ...) and the images in the viewport decoded. Calls onSlow after
 * BUFFER_SLOW_MS and onFinish once (at the latest after BUFFER_MAX_MS). Returns a cleanup.
 */
function watchReadiness(onSlow: () => void, onFinish: (elapsedMs: number) => void) {
  const startedAt = performance.now();
  let finished = false;
  let attempt = 0;
  let frame = 0;
  const finish = () => {
    if (finished) return;
    finished = true;
    window.clearTimeout(slowTimer); window.clearTimeout(maxTimer); unsubscribe();
    onFinish(performance.now() - startedAt);
  };
  const check = () => {
    attempt += 1; // a hold change invalidates any image wait already in flight
    if (finished || pendingSplashHolds().length) return;
    const token = attempt;
    window.cancelAnimationFrame(frame);
    // two frames, so DOM committed with the last release has laid out before the viewport is measured
    frame = window.requestAnimationFrame(() => { frame = window.requestAnimationFrame(() => {
      if (token !== attempt || finished) return;
      void waitForViewportImages().then(() => {
        if (token === attempt && !finished && !pendingSplashHolds().length) finish();
      });
    }); });
  };
  const unsubscribe = subscribeSplashHolds(check);
  const slowTimer = window.setTimeout(() => { if (!finished) onSlow(); }, BUFFER_SLOW_MS);
  const maxTimer = window.setTimeout(() => {
    if (!finished && pendingSplashHolds().length) console.warn("[splash] revealed by the fail-safe; still pending:", pendingSplashHolds());
    finish();
  }, BUFFER_MAX_MS);
  check();
  return () => {
    finished = true;
    window.cancelAnimationFrame(frame);
    window.clearTimeout(slowTimer); window.clearTimeout(maxTimer); unsubscribe();
  };
}

export default function GlobalPageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const previousPathname = useRef(pathname);
  const hasMounted = useRef(false);
  const timers = useRef<number[]>([]);
  const [bufferPhase, setBufferPhase] = useState<BufferPhase>("loading");
  const [slow, setSlow] = useState(false);
  const [routeTransitioning, setRouteTransitioning] = useState(false);

  const clearTimers = () => { timers.current.forEach((timer) => window.clearTimeout(timer)); timers.current = []; };
  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); };

  // Reveal: hold for the minimum time, fade out, then remove. Reduced motion: no minimum and no fade.
  const reveal = (elapsedMs: number, afterReveal?: () => void) => {
    if (prefersReducedMotion()) { setBufferPhase("ready"); setSlow(false); afterReveal?.(); return; }
    const remaining = Math.max(0, BUFFER_MIN_MS - elapsedMs);
    later(() => setBufferPhase("leaving"), remaining);
    later(() => { setBufferPhase("ready"); setSlow(false); }, remaining + BUFFER_READY_FADE_MS);
    if (afterReveal) later(afterReveal, remaining);
  };

  // First load: the splash is rendered from SSR; wait for the page before revealing it.
  useEffect(() => {
    const stop = watchReadiness(() => setSlow(true), (elapsed) => reveal(elapsed));
    return () => { stop(); clearTimers(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Client-side route changes: the new page's holds were taken in its own effects, which run before this one.
  useEffect(() => {
    if (!hasMounted.current) {
      hasMounted.current = true;
      previousPathname.current = pathname;
      return;
    }
    if (previousPathname.current === pathname) return;
    previousPathname.current = pathname;
    clearTimers();

    const reduced = prefersReducedMotion();
    // Reduced motion: no animated transition; cover only if the new page is not ready yet.
    if (reduced && !pendingSplashHolds().length) { setBufferPhase("ready"); return; }

    setBufferPhase("loading");
    setSlow(false);
    setRouteTransitioning(!reduced && pathname !== "/");
    const stop = watchReadiness(() => setSlow(true), (elapsed) => reveal(elapsed, () => later(() => setRouteTransitioning(false), ROUTE_TRANSITION_MS)));
    return () => { stop(); clearTimers(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const showBuffer = bufferPhase !== "ready";
  const frameClass = [
    "global-page-frame",
    showBuffer ? "is-buffering" : "is-ready",
    routeTransitioning ? "is-route-transitioning" : "",
  ].filter(Boolean).join(" ");

  return (
    <>
      <div aria-hidden="true" id="global-background-layer" />
      <div className={frameClass}>
        {pathname === "/" ? <HomeAudio /> : null}
        {children}
      </div>
      {showBuffer && (
        <div aria-label="Loading Chroma Fairy" className={`global-fairy-buffer ${bufferPhase === "leaving" ? "is-leaving" : ""}`} role="status">
          <AnimatedFairy intensity={0.86} priority size={122} />
          <p aria-live="polite" className={`global-fairy-buffer-note ${slow ? "is-visible" : ""}`}>{slow ? "Still loading…" : ""}</p>
        </div>
      )}
    </>
  );
}
