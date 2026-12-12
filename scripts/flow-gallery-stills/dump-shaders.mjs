// Prints the Flow Gallery shader sources as JSON so render.py can compile the exact GLSL the site ships.
// Usage: node scripts/flow-gallery-stills/dump-shaders.mjs > /tmp/flowg-shaders.json   (Node >= 22.18, strips TS types)
const mod = await import(new URL("../../components/flow-gallery/shaders.ts", import.meta.url).href);
process.stdout.write(JSON.stringify({
  SKY: mod.SKY,
  SURFACE_VERTEX: mod.SURFACE_VERTEX, SURFACE_FRAGMENT: mod.SURFACE_FRAGMENT,
  WATER_VERTEX: mod.WATER_VERTEX, WATER_FRAGMENT: mod.WATER_FRAGMENT,
}));
