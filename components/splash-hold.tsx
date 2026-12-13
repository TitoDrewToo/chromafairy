"use client";

import { useSplashHold } from "../lib/splash-readiness";

/** Keeps the fairy splash up while this is mounted (e.g. inside a Suspense fallback whose data is still streaming). */
export default function SplashHold({ label }: { label: string }) {
  useSplashHold(label);
  return null;
}
