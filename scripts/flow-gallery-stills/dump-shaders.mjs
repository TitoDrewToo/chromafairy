// Prints the Flow Gallery shader sources as JSON so render.py can compile the exact GLSL the site ships.
// Usage: node scripts/flow-gallery-stills/dump-shaders.mjs > /tmp/flowg-shaders.json   (Node >= 22.18, strips TS types)
const mod = await import(new URL("../../components/flow-gallery/shaders.ts", import.meta.url).href);
process.stdout.write(JSON.stringify({
  SKY: mod.SKY,
  BACKDROP_VERTEX: mod.BACKDROP_VERTEX, BACKDROP_FRAGMENT: mod.BACKDROP_FRAGMENT,
}));
