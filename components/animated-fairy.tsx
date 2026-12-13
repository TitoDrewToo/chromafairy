"use client";

import type { CSSProperties } from "react";
import { FAIRY_LOGO_LIGHT } from "../lib/brand";

type AnimatedFairyProps = {
  size?: number;
  intensity?: number;
  className?: string;
  /** Fetch the logo with high priority (the splash, which is on screen from the first paint). */
  priority?: boolean;
};

// Every animated layer here moves only transform and opacity, so the browser runs it on the compositor and
// the fairy keeps moving while the main thread is busy (shader compiles, texture uploads, hydration).
export default function AnimatedFairy({ size = 108, intensity = 0.72, className = "", priority = false }: AnimatedFairyProps) {
  const style = {
    "--fairy-size": `${size}px`,
    "--fairy-intensity": intensity,
  } as CSSProperties;

  return (
    <div aria-label="Chroma Fairy" className={`animated-fairy ${className}`} role="img" style={style}>
      <div className="animated-fairy-art">
        <span aria-hidden="true" className="animated-fairy-glow" />
        <img alt="" decoding="async" fetchPriority={priority ? "high" : "auto"} height={384} src={FAIRY_LOGO_LIGHT} width={256} />
        <span aria-hidden="true" className="animated-fairy-shimmer"><span className="animated-fairy-shimmer-band" /></span>
      </div>
    </div>
  );
}
