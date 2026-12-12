// Flow Gallery tuning knobs. Raise these first if an effect is not noticeable enough.

/** How strongly the floor reflects walls, ceiling and paintings (0 = none, ~1 = mirror). Kept low on purpose. */
export const WATER_REFLECTION_INTENSITY = 0.85;
/** How strongly ripples distort the water and reflection (0 = flat, 1 = default, 2 = choppy). */
export const WATER_RIPPLE_STRENGTH = 1;
/** Planar reflection render-target scale relative to the canvas (desktop only). */
export const WATER_REFLECTION_RESOLUTION = 0.65;
/** Live flow on wall paintings (0 = still, 1 = default, still very gentle). */
export const PAINTING_FLOW_AMPLITUDE = 1;
/** Share of nebula cells that hold a star (higher = more stars). */
export const STAR_DENSITY = 0.04;
/** Brightness of the nebula on walls and ceiling (keep low so paintings stay the hero). */
export const NEBULA_INTENSITY = 0.22;
/** Opacity of the iridescent "chroma streak" ribbons in the cosmos and water (0 = off). Translucent by design. */
export const CHROMA_STREAK_INTENSITY = 0.9;
/** Drift speed of the chroma streaks (1 = default, slow). */
export const CHROMA_STREAK_SPEED = 1;
/** How much the water reacts to the visitor moving (ripples + agitation); it settles back over ~2s. 0 = ignore movement. */
export const WATER_AGITATION = 1;
/** +1 keeps the current mapping (wheel down / swipe up = deeper). Set to -1 to flip scroll and swipe direction. */
export const SCROLL_DIRECTION = 1;
