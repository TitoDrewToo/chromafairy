// Page-readiness protocol for the fairy splash (components/global-page-transition.tsx).
//
// A page (or a component on it) takes a hold while something it needs is still loading and releases it when
// that thing is ready. The splash finishes once every hold is released (plus its own checks: viewport images,
// minimum time). Holds live in this module, so the order of mounting does not matter: a hold taken before the
// splash looks is simply counted when it does. Unmounting always releases (a page that goes away cannot block).
//
//   const release = holdSplash("shop-gallery");   // ...later: release();
//   useSplashHold("shop-data");                   // held while the component is mounted
import { useEffect } from "react";

type Listener = () => void;

const holds = new Map<number, string>();
const listeners = new Set<Listener>();
let nextId = 1;

function emit() {
  listeners.forEach((listener) => listener());
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("cf-splash-holds", { detail: { pending: pendingSplashHolds() } }));
}

/** Take a hold on the splash. Returns an idempotent release function. */
export function holdSplash(label: string): () => void {
  if (typeof window === "undefined") return () => {};
  const id = nextId++;
  holds.set(id, label);
  emit();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds.delete(id);
    emit();
  };
}

/** Labels of the holds still pending (for the splash and for debugging). */
export function pendingSplashHolds(): string[] {
  return Array.from(holds.values());
}

export function subscribeSplashHolds(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Hold the splash while the calling component is mounted (and `active`). */
export function useSplashHold(label: string, active = true) {
  useEffect(() => (active ? holdSplash(label) : undefined), [label, active]);
}

/** Resolves when the images currently inside the viewport (optionally within `root`) are loaded and decoded. */
export function waitForViewportImages(root: ParentNode = document, timeoutMs = 9000): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  const images = Array.from(root.querySelectorAll("img")).filter((image) => {
    const rect = image.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth;
  });
  const all = Promise.all(images.map((image) => image.decode().catch(() => undefined))).then(() => undefined);
  return Promise.race([all, new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs))]);
}
