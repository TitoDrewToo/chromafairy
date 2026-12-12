// Flow Gallery tuning knobs. Raise these first if an effect is not noticeable enough.
// Offline stills of the sky: python3 scripts/flow-gallery-stills/render.py (keep its TUNING mirror in step).

/** How strongly ripples distort the water and reflection (0 = flat, 1 = default, 2 = choppy). */
export const WATER_RIPPLE_STRENGTH = 1;
/** Live flow on wall paintings (0 = still, 1 = default, still very gentle). */
export const PAINTING_FLOW_AMPLITUDE = 1;
/** How much the water reacts to the visitor moving (ripples + agitation); it settles back over ~2s. 0 = ignore movement. */
export const WATER_AGITATION = 1;
/** +1 keeps the current mapping (wheel down / swipe up = deeper). Set to -1 to flip scroll and swipe direction. */
export const SCROLL_DIRECTION = 1;
/** 0 = faintly tinted water, 1 = pure obsidian black floor. */
export const FLOOR_DARKNESS = 0.96;
/** Strength of the procedural mirror on the floor (deep sky and paintings). Raise if not obvious. */
export const FLOOR_REFLECTION = 1;

// ---- deep sky behind the glass walls and ceiling (revision G) ----
/** Number of huge swept ring arcs in the sky (0-3). */
export const SKY_RING_COUNT = 3;
/** Width of the ring bands relative to their distance (1 = default; 0.7 slimmer arcs, 1.3 broader sweeps). */
export const SKY_RING_SCALE = 1;
/** Colour saturation of the sky (1 = as mixed, 1.25 = default, rich; 0.8 calmer). */
export const SKY_SATURATION = 1.25;
/** Overall brightness of the sky (1 = default). Lower it if the paintings stop dominating. */
export const SKY_BRIGHTNESS = 1;
/** Strength of the painterly nebula washes (0 = none, 0.8 = default). */
export const NEBULA_AMOUNT = 0.8;
/** Share of sky cells that hold a star (higher = more stars). */
export const STAR_DENSITY = 0.3;
/** Visibility of the glass: faint corner lines, panel joints and sheen (0 = invisible, 1 = default, 2 = clearly glass). */
export const GLASS_EDGE = 1;
/** Warp streaks rushing out of the vanishing point while walking; they fade within ~2s of stopping. 0 = off. */
export const WARP_ON_WALK = 0.8;
/** Watercolour edge pooling, pigment granulation and paper grain in the nebula (low = clean, high = painterly). */
export const WATERCOLOR_GRAIN = 0.4;
