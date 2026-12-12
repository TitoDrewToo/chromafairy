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
