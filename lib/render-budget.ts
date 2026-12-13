// Render-resolution budget for full-screen WebGL canvases (Flow Gallery, home backgrounds).
//
// Fill cost scales with the number of pixels drawn, not with devicePixelRatio, so the canvas resolution is
// capped by a TOTAL pixel budget: a big desktop window gets a lower ratio than a phone. The governor starts
// inside the budget and steps UP while frames are fast (up to maxBudgetPx and maxRatio), and back down if they
// get slow; after a step down it never climbs past that level again, so it cannot oscillate. Only the canvas
// resolution changes: textures keep their full size. Pure module (no DOM), unit-tested in scripts/tests.

export type GovernorOptions = {
  /** Starting pixel budget for the whole canvas (device pixels). */
  budgetPx: number;
  /** Highest budget the governor may climb to when frames are fast. */
  maxBudgetPx: number;
  /** Hard cap on the pixel ratio (never above the device's own ratio either). */
  maxRatio: number;
  /** Lowest pixel ratio, however big the window or slow the device. */
  minRatio: number;
  /** Average frame time (seconds) at or below which the governor may step up. Default ~54 fps. */
  fastFrame?: number;
  /** Average frame time (seconds) above which it steps down. Default ~38 fps. */
  slowFrame?: number;
  /** Frames per measurement window (default 30, about half a second at 60 fps). */
  windowFrames?: number;
  /** Budget multiplier per step. */
  stepFactor?: number;
  /** Lowest level (each level below 0 divides the budget by stepFactor). */
  minLevel?: number;
};

export type Verdict = "up" | "down" | null;

export type ResolutionGovernor = {
  /** Pixel ratio for a canvas of cssWidth x cssHeight CSS pixels on a screen with devicePixelRatio dpr. */
  ratio: (cssWidth: number, cssHeight: number, dpr: number) => number;
  /** Feed one frame's duration in seconds. Returns a verdict at the end of each measurement window. */
  sample: (dt: number) => Verdict;
  /** Apply a step. Returns false when already at the limit. */
  stepUp: () => boolean;
  stepDown: () => boolean;
  /** Current budget in device pixels. */
  budget: () => number;
};

export function ratioForBudget(cssWidth: number, cssHeight: number, dpr: number, budgetPx: number, maxRatio: number, minRatio: number) {
  const area = Math.max(1, cssWidth) * Math.max(1, cssHeight);
  const fit = Math.sqrt(budgetPx / area);
  const ceiling = Math.min(dpr || 1, maxRatio);
  return Math.max(Math.min(minRatio, ceiling), Math.min(ceiling, fit));
}

export function createResolutionGovernor(options: GovernorOptions): ResolutionGovernor {
  const fast = options.fastFrame ?? 0.0185;
  const slow = options.slowFrame ?? 0.026;
  const windowFrames = options.windowFrames ?? 30;
  const factor = options.stepFactor ?? 1.25;
  const minLevel = options.minLevel ?? -3;
  const topLevel = Math.max(0, Math.floor(Math.log(options.maxBudgetPx / options.budgetPx) / Math.log(factor) + 1e-9));
  let level = 0;
  let ceilingLevel = topLevel;
  let frames = 0; let total = 0; let skipWindows = 1; // the first window is warm-up (compiles, uploads)
  const budget = () => options.budgetPx * Math.pow(factor, level);
  return {
    budget,
    ratio: (w, h, dpr) => ratioForBudget(w, h, dpr, budget(), options.maxRatio, options.minRatio),
    sample: (dt) => {
      if (!(dt > 0) || dt > 0.25) return null; // tab switches, long pauses: not a frame-rate signal
      frames += 1; total += dt;
      if (frames < windowFrames) return null;
      const avg = total / frames; frames = 0; total = 0;
      if (skipWindows > 0) { skipWindows -= 1; return null; }
      if (avg > slow) return "down";
      if (avg <= fast && level < ceilingLevel) return "up";
      return null;
    },
    stepUp: () => {
      if (level >= ceilingLevel) return false;
      level += 1; return true; // climb briskly: the next window already measures the new level
    },
    stepDown: () => {
      if (level <= minLevel) return false;
      level -= 1; ceilingLevel = Math.min(ceilingLevel, level); skipWindows = 1; return true;
    },
  };
}
