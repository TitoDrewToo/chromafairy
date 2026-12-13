import { createResolutionGovernor } from "../../lib/render-budget";

// Pixel budget for the full-screen home backgrounds (v1, v2, v3). Phones keep their previous 1.25x ceiling;
// desktops start at about 1 MP (they used to render up to 1.75x with no governor at all, ~4-5 MP on a laptop)
// and climb while frames are fast. The painting textures are untouched: only the canvas resolution changes.
export function createHomeGovernor() {
  const small = window.innerWidth < 700;
  return createResolutionGovernor(small
    ? { budgetPx: 600_000, maxBudgetPx: 950_000, maxRatio: 1.25, minRatio: 0.6 }
    : { budgetPx: 1_000_000, maxBudgetPx: 2_500_000, maxRatio: 1.75, minRatio: 0.6 });
}
