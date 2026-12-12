// Flow Gallery tuning knobs. Raise these first if an effect is not noticeable enough.

/** How strongly ripples distort the water and reflection (0 = flat, 1 = default, 2 = choppy). */
export const WATER_RIPPLE_STRENGTH = 1;
/** Live flow on wall paintings (0 = still, 1 = default, still very gentle). */
export const PAINTING_FLOW_AMPLITUDE = 1;
/** Share of nebula cells that hold a star (higher = more stars). */
export const STAR_DENSITY = 0.035;
/** Opacity of the iridescent "chroma streak" ribbons in the cosmos and water (0 = off). Translucent by design. */
export const CHROMA_STREAK_INTENSITY = 1;
/** Drift speed of the chroma streaks (1 = default, slow). */
export const CHROMA_STREAK_SPEED = 1;
/** How much the water reacts to the visitor moving (ripples + agitation); it settles back over ~2s. 0 = ignore movement. */
export const WATER_AGITATION = 1;
/** +1 keeps the current mapping (wheel down / swipe up = deeper). Set to -1 to flip scroll and swipe direction. */
export const SCROLL_DIRECTION = 1;
/** How far the bands stretch toward the vanishing point (with extra fine streaks) while walking; settles in ~2s. 0 = off. */
export const WARP_ON_WALK = 0.7;
/** Watercolour edge bleed, pigment pooling and paper grain on the bands (low = clean, high = painterly). */
export const WATERCOLOR_GRAIN = 0.35;
/** 0 = faintly tinted water, 1 = pure obsidian black floor. */
export const FLOOR_DARKNESS = 0.96;
/** Strength of the procedural mirror on the floor (bands, ceiling and paintings). Raise if not obvious. */
export const FLOOR_REFLECTION = 1;
/** Share of form slots that hold a curling ring form (0 = empty hall, 1 = full). Keep modest: lots of dark space. */
export const FORM_DENSITY = 0.55;
/** Size of the forms (1 = default; 0.6 small, 1.5 sweeping). */
export const FORM_SCALE = 1;
/** How much the ring forms twist and warp into U and S curves (0 = plain ellipses). */
export const CURL_AMOUNT = 1;
/** Bokeh / warp burst frequency (1 = one bloom every ~16s per burst; 0 disables bursts). */
export const BURST_RATE = 1;
/** Strength of the painterly nebula washes (0 = none). */
export const NEBULA_WASH = 0.5;
/** Share of cells with a diagonal shooting-star streak (0 = none). */
export const SHOOTING_STARS = 0.35;
