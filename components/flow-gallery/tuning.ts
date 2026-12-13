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
/** How far one scroll or swipe walks (1 = original, 1.6 = default, lighter). Raise if walking still feels heavy. */
export const WALK_SENSITIVITY = 1.6;
/** How quickly the camera catches up with your scroll (4.2 = original glide, 6 = default, snappier). */
export const WALK_RESPONSE = 6;
/** Top walking speed in hall units per second. A hard swipe accelerates up to this and eases into place (raise for faster travel). */
export const WALK_MAX_SPEED = 9;
/** How far ahead of the camera input can queue up, in hall units. Keeps a burst of swipes from flinging the camera far away. */
export const WALK_MAX_LEAD = 10;
/** 0 = faintly tinted water, 1 = pure obsidian black floor. */
export const FLOOR_DARKNESS = 0.96;
/** Strength of the procedural mirror on the floor (deep sky and paintings). Raise if not obvious. */
export const FLOOR_REFLECTION = 1;

// ---- deep sky: one continuous dome, no corridor box (revision H/H2: ref 7 nebula clouds) ----
/** Colour saturation of the sky (1 = as mixed, 1.5 = default, rich; 1.1 calmer). */
export const SKY_SATURATION = 1.5;
/** Overall brightness of the sky (1.1 = default). Lower it if the paintings stop dominating. */
export const SKY_BRIGHTNESS = 1.1;
/** Strength of the nebula clouds (0 = stars only, 1 = default). */
export const CLOUD_AMOUNT = 1;
/** Size of the cloud forms (1 = default; 1.4 larger masses, 0.7 finer and busier). */
export const CLOUD_SCALE = 1;
/** Strength of the thin filaments and near wisps (0 = soft masses only). */
export const FILAMENT_AMOUNT = 1;
/** Darkness of the dust lanes cutting through the clouds (0 = none, 1 = deep). */
export const DUST_LANES = 0.8;
/** How strongly the cloud layers shift with walking (near wisps stream past faster than far clouds). 0 = fixed sky. */
export const CLOUD_PARALLAX = 1;
/** Slow drift of the clouds at rest along the sides and overhead (1 = about a quarter of walking pace; 0 = still). */
export const CLOUD_DRIFT = 1;
/** Share of sky cells that hold a star (higher = more stars). */
export const STAR_DENSITY = 0.35;
/** Share of sky cells (coarse grid) holding a four-point sparkle star (0 = none). */
export const SPARKLE_STARS = 0.1;
/** Faint radial speed streaks while walking; they fade within ~2s of stopping. 0 = off. */
export const WARP_ON_WALK = 0.5;

// ---- signs ----
/** The floating "Welcome · Chroma Fairy / <first wing>" sign at the start of the hall. The "Entering · <Series>"
 *  signs at later wings are unaffected. Set to true to bring the welcome sign back. */
export const SHOW_WELCOME_SIGN = false;
