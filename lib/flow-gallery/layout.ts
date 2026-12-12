// Pure corridor layout for the Flow Gallery: wings (series), bends, painting stops, path maths.
import type { CatalogueWork } from "../../components/shop-catalogue";

export const CORRIDOR = {
  halfWidth: 2.3,
  height: 4,
  eye: 1.62,
  hangY: 1.6,
  bendRadius: 4.8,
  step: 3.9,
  leadIn: 3.6,
  leadOut: 3.6,
} as const;

export type Side = 1 | -1; // 1 = right wall, -1 = left wall

export type PathPiece = {
  kind: "straight" | "arc";
  s0: number;
  length: number;
  x0: number;
  z0: number;
  h0: number;
  sigma: 1 | -1; // arcs: +1 turns right, -1 turns left
  radius: number;
};

export type Hanging = { index: number; work: CatalogueWork; wing: number; s: number; side: Side };

export type Wing = {
  index: number;
  name: string;
  isStudio: boolean;
  works: CatalogueWork[];
  sStart: number; // wing range on the loop (junction midpoints); the first wing's start may be negative (closing bend)
  sEnd: number;
  signS: number; // where the hanging "Entering" sign sits
  firstStop: number;
  firstHanging: number;
  bendSigma: 1 | -1 | null; // bend that leads INTO this wing (null when it follows a straight join)
};

export type PathPoint = { x: number; z: number; h: number };
export type WingState = { wing: number; ws: number; we: number };

export type Layout = {
  wings: Wing[];
  pieces: PathPiece[]; // one period of the loop
  hangings: Hanging[];
  length: number; // period of the loop
  closing: boolean; // true when a closing bend joins the last wing back to the first
  shift: { dx: number; dz: number }; // translation applied per period (the path returns with the same heading)
  bounds: number[]; // wing boundaries b[0..n]; b[n] = b[0] + length
  pointAt: (s: number) => PathPoint; // any s: the loop repeats, translated by `shift` each period
  wallPoint: (s: number, side: Side, inset: number) => { x: number; z: number; nx: number; nz: number; h: number };
  wingState: (s: number) => WingState;
  unrolledPieces: (k: number) => PathPiece[]; // pieces for periods -k..+k (geometry, so the seam is never visible)
};

const STUDIO_NAME = "Open studio";

function sortWorks(a: CatalogueWork, b: CatalogueWork) {
  return b.year - a.year || (a.month ?? 13) - (b.month ?? 13) || a.title.localeCompare(b.title);
}

export function groupWings(works: CatalogueWork[]) {
  const map = new Map<string, { name: string; works: CatalogueWork[] }>();
  const studio: CatalogueWork[] = [];
  works.forEach((work) => {
    if (!work.series_id || !work.series_name) { studio.push(work); return; }
    const entry = map.get(work.series_id) ?? { name: work.series_name, works: [] };
    entry.works.push(work);
    map.set(work.series_id, entry);
  });
  const series = Array.from(map.values()).map((entry) => ({ ...entry, works: entry.works.sort(sortWorks) }))
    .sort((a, b) => Math.max(...b.works.map((w) => w.year)) - Math.max(...a.works.map((w) => w.year)) || a.name.localeCompare(b.name));
  const groups = series.map((entry) => ({ ...entry, isStudio: false }));
  if (studio.length) groups.push({ name: STUDIO_NAME, works: studio.sort(sortWorks), isStudio: true });
  return groups;
}

// The hall is a closed loop: the path ends with the same heading it started with (an even number of
// alternating left/right bends, with a closing bend when needed), so period k is period 0 translated by k*shift.
export function buildLayout(works: CatalogueWork[]): Layout {
  const { halfWidth: hw, bendRadius: R, step, leadIn, leadOut } = CORRIDOR;
  const groups = groupWings(works);
  const n = groups.length;
  const pieces: PathPiece[] = [];
  const wings: Wing[] = [];
  const hangings: Hanging[] = [];
  let s = 0; let x = 0; let z = 0; let h = 0;
  let bendCount = 0;
  let side: Side = 1;
  const bendMids: number[] = [];

  const addBend = () => {
    const sigma: 1 | -1 = bendCount % 2 === 0 ? 1 : -1;
    bendCount += 1;
    const length = (R * Math.PI) / 2;
    pieces.push({ kind: "arc", s0: s, length, x0: x, z0: z, h0: h, sigma, radius: R });
    const h1 = h + sigma * (Math.PI / 2);
    x = x - sigma * R * (Math.cos(h1) - Math.cos(h));
    z = z - sigma * R * (Math.sin(h1) - Math.sin(h));
    h = h1;
    bendMids.push(s + length / 2);
    s += length;
    return sigma;
  };

  groups.forEach((group, wi) => {
    const bendSigma = wi > 0 ? addBend() : null;
    const straightStart = s;
    const length = leadIn + Math.max(0, group.works.length - 1) * step + leadOut;
    pieces.push({ kind: "straight", s0: s, length, x0: x, z0: z, h0: h, sigma: 1, radius: 0 });
    const firstHanging = hangings.length;
    group.works.forEach((work, i) => {
      hangings.push({ index: hangings.length, work, wing: wi, s: straightStart + leadIn + i * step, side });
      side = (side === 1 ? -1 : 1) as Side;
    });
    x += Math.sin(h) * length; z -= Math.cos(h) * length; s += length;
    wings.push({ index: wi, name: group.name, isStudio: group.isStudio, works: group.works, sStart: 0, sEnd: 0, signS: straightStart + Math.min(5.6, length - 1), firstStop: straightStart + leadIn, firstHanging, bendSigma });
  });
  // Odd number of bends would leave the path turned: add a closing bend so the loop returns with the same heading.
  const closing = bendCount % 2 === 1;
  if (closing) addBend();
  const length = s;
  const shift = { dx: x, dz: z };
  const closingMid = closing ? bendMids[bendMids.length - 1] : length;

  // wing boundaries on the loop
  const bounds: number[] = new Array(n + 1);
  for (let i = 1; i < n; i += 1) bounds[i] = bendMids[i - 1];
  bounds[n] = closingMid;
  bounds[0] = closing ? closingMid - length : 0;
  wings.forEach((w, i) => { w.sStart = bounds[i]; w.sEnd = bounds[i + 1]; });
  if (closing) wings[0].signS = closingMid; // the first wing is entered through the closing bend

  const poseIn = (sl: number): PathPoint => {
    let piece = pieces[pieces.length - 1];
    for (const candidate of pieces) { if (sl < candidate.s0 + candidate.length) { piece = candidate; break; } }
    const u = sl - piece.s0;
    if (piece.kind === "straight") return { x: piece.x0 + Math.sin(piece.h0) * u, z: piece.z0 - Math.cos(piece.h0) * u, h: piece.h0 };
    const hh = piece.h0 + (piece.sigma * u) / piece.radius;
    return {
      x: piece.x0 - piece.sigma * piece.radius * (Math.cos(hh) - Math.cos(piece.h0)),
      z: piece.z0 - piece.sigma * piece.radius * (Math.sin(hh) - Math.sin(piece.h0)),
      h: hh,
    };
  };

  const pointAt = (sample: number): PathPoint => {
    if (!pieces.length) return { x: 0, z: -sample, h: 0 };
    const k = Math.floor(sample / length);
    const p = poseIn(sample - k * length);
    return { x: p.x + k * shift.dx, z: p.z + k * shift.dz, h: p.h };
  };

  const wallPoint: Layout["wallPoint"] = (sample, wallSide, inset) => {
    const p = pointAt(sample);
    const rx = Math.cos(p.h); const rz = Math.sin(p.h);
    const d = wallSide * (hw - inset);
    return { x: p.x + rx * d, z: p.z + rz * d, nx: -wallSide * rx, nz: -wallSide * rz, h: p.h };
  };

  const wingState = (sample: number): WingState => {
    const sl = sample - Math.floor(sample / length) * length;
    if (closing && sl >= bounds[n]) return { wing: 0, ws: bounds[n], we: bounds[1] + length };
    for (let i = 0; i < n; i += 1) if (sl < bounds[i + 1]) return { wing: i, ws: bounds[i], we: bounds[i + 1] };
    return { wing: n - 1, ws: bounds[n - 1], we: bounds[n] };
  };

  const unrolledPieces = (k: number): PathPiece[] => {
    const out: PathPiece[] = [];
    for (let j = -k; j <= k; j += 1) pieces.forEach((p) => out.push({ ...p, s0: p.s0 + j * length, x0: p.x0 + j * shift.dx, z0: p.z0 + j * shift.dz }));
    return out;
  };

  return { wings, pieces, hangings, length, closing, shift, bounds, pointAt, wallPoint, wingState, unrolledPieces };
}
