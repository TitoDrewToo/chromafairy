// Dominant-colour extraction for the Flow Gallery.
// Pure functions (no DOM, no three) so they can be unit-checked in plain node.
// Colours are sRGB floats in 0..1.

export type RGB = [number, number, number];
export type Swatch = { rgb: RGB; weight: number };

// Calm brand fallback (deep teal -> sage -> cream -> bronze) used until paintings load.
export const DEFAULT_PALETTE: RGB[] = [
  [0.1, 0.16, 0.17],
  [0.22, 0.34, 0.34],
  [0.42, 0.52, 0.48],
  [0.68, 0.6, 0.46],
  [0.8, 0.74, 0.62],
];

const dist2 = (a: RGB, b: RGB) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const lightness = (c: RGB) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];

// Weighted k-means with deterministic, weighted farthest-point seeding.
export function kmeans(points: Swatch[], k: number, iterations = 10): Swatch[] {
  const pts = points.filter((p) => p.weight > 0);
  if (!pts.length) return [];
  const centers: RGB[] = [];
  const first = pts.reduce((best, p) => (p.weight > best.weight ? p : best), pts[0]);
  centers.push([...first.rgb] as RGB);
  while (centers.length < Math.min(k, pts.length)) {
    let bestScore = -1;
    let bestPoint = pts[0];
    for (const p of pts) {
      const d = Math.min(...centers.map((c) => dist2(c, p.rgb)));
      const score = d * (0.35 + p.weight);
      if (score > bestScore) { bestScore = score; bestPoint = p; }
    }
    if (bestScore <= 1e-9) break;
    centers.push([...bestPoint.rgb] as RGB);
  }
  let weights = new Array<number>(centers.length).fill(0);
  for (let iter = 0; iter < iterations; iter += 1) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (const p of pts) {
      let bi = 0;
      let bd = Infinity;
      centers.forEach((c, i) => { const d = dist2(c, p.rgb); if (d < bd) { bd = d; bi = i; } });
      const s = sums[bi];
      s[0] += p.rgb[0] * p.weight; s[1] += p.rgb[1] * p.weight; s[2] += p.rgb[2] * p.weight; s[3] += p.weight;
    }
    weights = sums.map((s) => s[3]);
    sums.forEach((s, i) => { if (s[3] > 0) centers[i] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  return centers.map((rgb, i) => ({ rgb, weight: weights[i] })).filter((c) => c.weight > 0).sort((a, b) => b.weight - a.weight);
}

// RGBA bytes (e.g. a 16x16 canvas ImageData) -> up to k dominant swatches, weights summing to 1.
export function extractSwatches(data: ArrayLike<number>, k = 5): Swatch[] {
  const pts: Swatch[] = [];
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    pts.push({ rgb: [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255], weight: 1 });
  }
  const result = kmeans(pts, k);
  const total = result.reduce((sum, s) => sum + s.weight, 0) || 1;
  return result.map((s) => ({ rgb: s.rgb, weight: s.weight / total }));
}

function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  const max = Math.max(r, g, b); const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h /= 6;
  return [h, s, l];
}

function hslToRgb([h, s, l]: [number, number, number]): RGB {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    let x = t; if (x < 0) x += 1; if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}

// Keep surfaces calm so the paintings stay the hero: slightly desaturated, lightness compressed.
export function tame(rgb: RGB): RGB {
  const [h, s, l] = rgbToHsl(rgb);
  return hslToRgb([h, Math.min(1, s * 0.74), 0.2 + Math.min(1, Math.max(0, l)) * 0.5]);
}

// Wing palette = weighted blend of every painting's swatches (each painting counts equally),
// re-clustered to `k` colours, tamed, and ordered dark -> light so the shader ramp reads smoothly.
export function blendPalettes(sets: Swatch[][], k = 5): RGB[] {
  const usable = sets.filter((set) => set.length);
  if (!usable.length) return DEFAULT_PALETTE.map((c) => [...c] as RGB);
  const pooled: Swatch[] = [];
  usable.forEach((set) => set.forEach((s) => pooled.push({ rgb: s.rgb, weight: s.weight / usable.length })));
  const clusters = kmeans(pooled, k).map((c) => tame(c.rgb));
  const palette = clusters.sort((a, b) => lightness(a) - lightness(b));
  if (!palette.length) return DEFAULT_PALETTE.map((c) => [...c] as RGB);
  // Fewer distinct colours than slots: insert blended midpoints so the dark -> light ramp stays smooth.
  while (palette.length < k) {
    if (palette.length === 1) { palette.push(tame([Math.min(1, palette[0][0] * 1.25), Math.min(1, palette[0][1] * 1.25), Math.min(1, palette[0][2] * 1.25)])); continue; }
    let gap = 0; let at = 0;
    for (let i = 0; i < palette.length - 1; i += 1) { const d = dist2(palette[i], palette[i + 1]); if (d >= gap) { gap = d; at = i; } }
    const a = palette[at]; const b = palette[at + 1];
    palette.splice(at + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]);
  }
  return palette.slice(0, k);
}
