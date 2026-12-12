# Flow Gallery — /shop default view (spec, 2026-12-12, owner-approved)

## Goal
`/shop` opens in an immersive **Gallery** view by default: a walkable, winding corridor whose walls,
ceiling and floor flow slowly like the homepage's moving-painting wallpaper, while the paintings on the
walls stay perfectly still. A **Gallery / Grid** toggle switches to today's shop (`ShopCatalogue`),
unchanged, for a formal view. The choice is remembered.

## What exists (reuse, do not duplicate)
- Data: `app/shop/page.tsx` → `ShopData()` builds `CatalogueWork[]` (works + series + work_images, image URLs via `getArtworkUrl`). Pass the same array to both views.
- Grid view: `components/shop-catalogue.tsx` (`ShopCatalogue`) — keep byte-for-byte behaviour.
- Inquiry: `components/work-inquiry-modal.tsx` and `/shop/[slug]` detail pages. There is no cart; the CTA stays Inquire / view piece.
- Motion: `three` is a dependency; `components/backgrounds/omma-v2.ts`, `omma-v3.ts` hold the homepage flow shaders (fbm warp, flow advection). Read `docs/Motion_and_Dynamic_Background_Playbook.md` first and follow it.
- Next.js here has breaking changes: read the relevant guide in `node_modules/next/dist/docs/` before writing code (AGENTS.md).

## Behaviour
1. **Default view**: Gallery for everyone. Exceptions → Grid: `prefers-reduced-motion: reduce`, no WebGL, or WebGL init error (fail to Grid silently, log via existing client error monitor). Choice stored in `localStorage` (`cf-shop-view`), wrapped in try/catch; URL `?view=grid|gallery` overrides.
2. **Corridor**: three.js scene. Collections (series) become wings; works without a series go in a closing "Open studio" wing. Between wings, a real **bend** (the path turns left or right, alternating) with a soft-lit junction label ("Entering · <Series>"). Paintings hang on alternating walls at eye level, correct aspect ratio (from image size / work dimensions), thin frame, warm spotlight halo.
3. **Flowing surfaces**: walls, ceiling and floor use a flow shader adapted from omma-v3 (procedural; no video). Paintings themselves are static textured planes — no shader distortion on artworks.
4. **Colours follow the paintings**: at runtime, for each loaded painting texture, compute 4–5 dominant colours (downsample to ~16×16 on a canvas, simple k-means or median-cut). Each wing's palette = blend of its paintings' colours. The surface shader receives two palettes + a mix factor and crossfades as the visitor walks between wings. Keep it calm and slightly desaturated so paintings stay the hero.
5. **Magic, light**: drifting fairy-dust particles (few hundred, additive, tiny), halos that brighten as you approach a piece, gentle shimmer on hover. Optional: reuse the site's existing sound toggle if present on the page; never autoplay.
6. **Movement**: wheel/trackpad scroll and drag/swipe move along the path (eased, inertia), ← → buttons and keyboard arrows step piece to piece, Home/End jump. A bottom caption: "You are walking through · <Series>" with prev/next collection links.
7. **Look closer**: hover shows a small "Look closer" pill; click/tap/Enter opens an overlay (framed large image, title, year, series, dimensions, availability/price per existing rules incl. price_on_request, links: "View piece" → `/shop/[slug]`, and the existing Inquire action). Esc/backdrop closes; focus trapped and restored.
8. **Toggle**: top-right "Gallery · Grid" segmented control, keyboard accessible, matching site typography.

## Performance and accessibility guardrails
- Lazy-load textures by proximity (load next/prev wing only), max texture size 2048, `renderer.setPixelRatio(min(devicePixelRatio, 1.5))`, surface shader at reduced resolution if needed, pause rendering when the tab is hidden or the view is Grid. Dispose everything on unmount.
- Mobile: same Gallery with lighter settings (fewer particles, lower pixel ratio). Target smooth on a mid-range phone.
- Every work reachable in both views; Gallery has a visually hidden list of works with links for screen readers.
- No new runtime dependencies beyond what is in package.json unless essential (justify).

## Closure criteria
- `npm run lint` and `npm run build` pass.
- Grid view unchanged; `/shop/[slug]` unchanged.
- Gallery default; toggle persists; reduced-motion / no-WebGL fall back to Grid.
- Owner tests on the Vercel preview of branch `feat/flow-gallery` (Andrew does all browser testing).

## Delivery
Two increments on branch `feat/flow-gallery`: (A) corridor + bends + flowing palette surfaces + static paintings + toggle; (B) movement polish, Look closer overlay, particles/halos, guardrails. Push after each; report what to look at on the preview.

## v2 concept (increment C, owner-approved 2026-12-12)
- **Gestures**: wheel/trackpad and swipe/drag only move continuously along the path (no auto-steps, no idle snap). A painting opens in Look closer only by hover + click (tap on touch; a drag beyond ~7px never counts as a tap). Arrow keys and the ‹ › buttons remain optional next-painting shortcuts. Every work stays reachable via the hidden screen-reader list and Grid.
- **Paintings live while walking, still when viewed**: wall paintings carry a gentle flow (omma-v3 painting-flow technique per artwork texture, small amplitude). They ease to still when their Look closer overlay opens (the overlay always shows the true still image), and when far away or under low power.
- **Walls and ceiling = living cosmos**: slow domain-warped nebula plus sparse twinkling stars, tinted by the current/next wing palette (existing crossfade). Dark and calm. Fairy dust becomes warm, slow, firefly-like starlight with occasional twinkles.
- **Chroma streaks**: soft translucent iridescent ribbons (oil-on-water / aurora) drift through the nebula and the water (and its reflection). Hues come from the wing palette plus a slow spectrum shift.
- **Floor = water**: slow drift and soft ripples that spread from the viewer as they walk. Desktop: planar reflection (three Reflector, half resolution) distorted by ripples. Phone / low-power / after the perf governor trips: a cheap fake reflection (palette-tinted glossy water with painting glow colours, no second scene render). Reflection stays mild and toned.
- **Reduced motion**: still starfield and streaks, calm still water, still paintings, no dust.
- **Tuning** (`components/flow-gallery/tuning.ts`): `WATER_REFLECTION_INTENSITY` (0.42), `WATER_RIPPLE_STRENGTH` (1), `WATER_REFLECTION_RESOLUTION` (0.5), `PAINTING_FLOW_AMPLITUDE` (1), `STAR_DENSITY` (0.11), `NEBULA_INTENSITY` (0.62), `CHROMA_STREAK_INTENSITY` (0.5), `CHROMA_STREAK_SPEED` (1).
- **Governor order**: drop planar reflection, then pixel ratio (floor 0.75), then starlight count; painting flow radius shrinks under low power.

### v2 revision D (owner feedback)
- **No automatic head-turns**: while walking the camera faces down the corridor and only follows the path's curve. `SCROLL_DIRECTION` (tuning.ts, default 1 = wheel down / swipe up walks deeper) can be flipped to -1.
- **Piece interaction, three steps**: (1) hover shows "Look closer" by the painting (touch: first tap shows it); (2) click/second tap eases the camera in to frame the painting (the only head-turn), the painting goes still and a "View piece" button appears beneath it; scroll, swipe, arrow keys, Esc or clicking away returns to walking; (3) "View piece" opens the details overlay (View piece link, Inquire).
- **Dimensional streaks**: luminous prismatic ribbons stream along walls and ceiling (over a dark base, faint nebula, few stars), drifting faster while walking. Paintings get a soft dark vignette behind the frame.
- **Water**: stronger reflection, clearer ripples, slow current; walking agitates it (extra ripples, faster clock) and it settles back in ~2s. The fake reflection (phone/low power) picks up streak colours and painting glows.
- New/changed tuning defaults: `WATER_REFLECTION_INTENSITY` 0.85, `WATER_REFLECTION_RESOLUTION` 0.65, `CHROMA_STREAK_INTENSITY` 0.9, `STAR_DENSITY` 0.04, `NEBULA_INTENSITY` 0.22, new `WATER_AGITATION` 1, new `SCROLL_DIRECTION` 1.

### v2 revision E (reference-driven surfaces; refs in docs/flow-gallery-refs/, not committed)
- **Walls and ceiling**: broad layered ring-band ribbons (fine parallel striations, crisp edges, white-hot cores, hue shifting across each band, biased to the wing palette) over near-black with sparse stars. Faint watercolour edge bleed, pigment pooling and paper grain.
- **Warp on walk**: bands stretch toward the vanishing point with extra fine streaks while walking, settling back over ~2s. Mild, never strobing. Reduced motion: static.
- **Floor**: near-black obsidian water. The reflection is a procedural mirror: the reflected ray is intersected with the wall or ceiling and the same band function is evaluated there, plus the four nearest paintings are mirrored with their real textures (glow colour until loaded). Fresnel and distance fade. Walking stirs the ripples (the mirror distorts), then it settles back to a near-clean mirror. The planar Reflector was removed (no second scene render, same path on phone).
- **Tuning** (`tuning.ts`): `BAND_COUNT` 3, `BAND_WIDTH` 1, `BAND_STRIATION` 0.6, `WARP_ON_WALK` 0.7, `WATERCOLOR_GRAIN` 0.35, `FLOOR_DARKNESS` 0.96, `FLOOR_REFLECTION` 1 (plus existing `CHROMA_STREAK_INTENSITY` 1, `CHROMA_STREAK_SPEED`, `WATER_RIPPLE_STRENGTH`, `WATER_AGITATION`, `STAR_DENSITY` 0.035). Removed: `WATER_REFLECTION_INTENSITY`, `WATER_REFLECTION_RESOLUTION`, `NEBULA_INTENSITY`.

### v2 revision F (cosmic forms and a looping hall; floor unchanged)
- **Walls and ceiling = a field of distinct forms**, not corridor-aligned bands. The hall is divided into cells (about 7 m), each with its own random seed, so every stretch differs and there are large dark gaps. Forms: (a) curling ring forms (refs 1-2): twisted, domain-warped ellipses that bend into U and S shapes, with fine striations, crisp edges and white-hot cores, whose curvature drifts slowly; (b) bokeh / warp bursts (refs 3-5): soft colour clusters with blurred particle sprays from a hidden centre that bloom and fade over seconds; (c) painterly nebula washes with grain (ref 6) and occasional diagonal shooting-star streaks. Hues follow the wing palettes. Forms stretch toward the direction of travel and bursts intensify while walking, then settle (about 2s). A deeper vignette plane keeps every painting's surroundings dark. The floor mirror evaluates the same function.
- **Looping hall**: no dead end. The path returns with the same heading (an even number of alternating bends, with a closing bend if needed), so the hall repeats every period with a pure translation. The geometry, paintings and signs are duplicated past the seam (about 36 m) and the camera position wraps modulo the length, so the wrap is invisible. Per-cell seeds, the water waves (quantised wavenumbers) and the dust are all periodic or continuous across the seam. A gentle burst flourish blooms at the seam as you pass; the caption returns to the first collection and Previous/Next collection wrap.
- **Tuning**: `FORM_DENSITY` 0.55, `FORM_SCALE` 1, `CURL_AMOUNT` 1, `BURST_RATE` 1, `NEBULA_WASH` 0.5, `SHOOTING_STARS` 0.35 (replace BAND_*); `WARP_ON_WALK` 0.7, `WATERCOLOR_GRAIN` 0.35, `STAR_DENSITY`, `CHROMA_STREAK_INTENSITY` (overall luminance) unchanged. Performance governor: bursts and nebula detail first, then pixel ratio, then starlight.

### v2 revision G (deep sky behind glass; floor, hall, gestures, paintings, UI unchanged)
- **Why F failed**: the cosmos was painted on the wall surfaces (screens on walls), as small discrete shapes, with hard white blobs and stationary ray fans (stage lighting), mirrored left/right. The references are views into deep space with a few huge soft sweeps; the warp references mean travel.
- **Deep sky**: the cosmos is a function of view direction only (`SKY` chunk in `shaders.ts`, `skyColor(dir)`), a far field like a skybox, so it reads as infinitely far away, turns with the bends and is seamless across the loop by construction. The nearer layers (rings, nebula, flare star) yaw slightly with position through `uPar = 2pi * s / loop length`, which is periodic, so the parallax is continuous over the seam. Layers: dense star field at three depths plus a few brighter stars and one soft flare star with spikes; a painterly nebula river with brush-stroke streaks, watercolour edge pooling, granulation and paper grain (thin wash = blue/violet, dense = warm); two or three huge ring systems seen near edge-on (refs 1-2), with fine anti-aliased striations, luminous cores, a thin bright rim and a gentle S-curl, placed asymmetrically around the two headings the hall uses (one ring dominates each heading, the river crosses overhead). Colours: a saturated cosmic gradient (teal, deep blue, violet, magenta, coral, amber) biased toward the current wing palette, which is re-saturated.
- **Glass**: walls and ceiling are near-invisible glass in front of the sky: faint corner lines (wall/water, wall/ceiling), faint panel joints and a faint grazing sheen. The dark vignette behind each painting stays, so the art dominates and appears to hang in space.
- **Warp only while walking** (refs 3-5): radial streaks and soft colour sprays rush out of the corridor's vanishing direction (inward when walking back), scaled by walk speed, gone within about 2s of stopping. All stationary ray fans, bursts, blobs and the seam flourish are deleted.
- **Floor**: unchanged look; the mirror now reflects the sky along the mirrored view direction (toned to keep the obsidian) plus the four nearest paintings. Its rings use one striation octave (cheaper; fine stripes under ripples read as marbling).
- **Tuning** (`tuning.ts`): `SKY_RING_COUNT` 3, `SKY_RING_SCALE` 1, `SKY_SATURATION` 1.25, `SKY_BRIGHTNESS` 1, `NEBULA_AMOUNT` 0.8, `STAR_DENSITY` 0.3, `GLASS_EDGE` 1, `WARP_ON_WALK` 0.8, `WATERCOLOR_GRAIN` 0.4. Removed: `FORM_DENSITY`, `FORM_SCALE`, `CURL_AMOUNT`, `BURST_RATE`, `NEBULA_WASH`, `SHOOTING_STARS`, `CHROMA_STREAK_INTENSITY`, `CHROMA_STREAK_SPEED`.
- **Performance**: desktop nebula 5 octaves / 3 striation octaves; phone 4 / 2. Governor: nebula octaves to 3 and striations to 1 first (the warp/lane noise thins with them), then pixel ratio (floor 0.75), then starlight.
- **Offline stills** (no browser): `scripts/flow-gallery-stills/` compiles the exact shipped GLSL headlessly (moderngl + EGL/llvmpipe, three's WebGL2 prefix) over a straight stretch of the hall with stand-in paintings: `pip install moderngl numpy pillow`, then `python3 scripts/flow-gallery-stills/render.py [out_dir]` (default `/home/claude/flowg-stills`; `FLOWG_TUNING=KEY=value,...` overrides, `FLOWG_ONLY=<prefix>` renders one shot). Outputs are not committed. Keep its tuning mirror in step with `tuning.ts`.
