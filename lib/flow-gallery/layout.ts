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
  sStart: number; // inclusive range owned by this wing (junction midpoints)
  sEnd: number;
  signS: number; // where the hanging "Entering" sign sits
  firstStop: number;
  firstHanging: number;
  bendSigma: 1 | -1 | null; // bend that leads INTO this wing (null for the first)
};

export type PathPoint = { x: number; z: number; h: number };

export type Layout = {
  wings: Wing[];
  pieces: PathPiece[];
  hangings: Hanging[];
  length: number;
  pointAt: (s: number) => PathPoint;
  wallPoint: (s: number, side: Side, inset: number) => { x: number; z: number; nx: number; nz: number; h: number };
  wingAt: (s: number) => number;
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

export function buildLayout(works: CatalogueWork[]): Layout {
  const { halfWidth: hw, bendRadius: R, step, leadIn, leadOut } = CORRIDOR;
  const groups = groupWings(works);
  const pieces: PathPiece[] = [];
  const wings: Wing[] = [];
  const hangings: Hanging[] = [];
  let s = 0; let x = 0; let z = 0; let h = 0;
  let bendCount = 0;
  let side: Side = 1;

  groups.forEach((group, wi) => {
    let bendSigma: 1 | -1 | null = null;
    let bendMid = 0;
    if (wi > 0) {
      const sigma: 1 | -1 = bendCount % 2 === 0 ? 1 : -1;
      bendCount += 1;
      const length = (R * Math.PI) / 2;
      pieces.push({ kind: "arc", s0: s, length, x0: x, z0: z, h0: h, sigma, radius: R });
      const h1 = h + sigma * (Math.PI / 2);
      x = x - sigma * R * (Math.cos(h1) - Math.cos(h));
      z = z - sigma * R * (Math.sin(h1) - Math.sin(h));
      h = h1;
      bendMid = s + length / 2;
      s += length;
      bendSigma = sigma;
    }
    const straightStart = s;
    const length = leadIn + Math.max(0, group.works.length - 1) * step + leadOut;
    pieces.push({ kind: "straight", s0: s, length, x0: x, z0: z, h0: h, sigma: 1, radius: 0 });
    const firstHanging = hangings.length;
    group.works.forEach((work, i) => {
      hangings.push({ index: hangings.length, work, wing: wi, s: straightStart + leadIn + i * step, side });
      side = (side === 1 ? -1 : 1) as Side;
    });
    x += Math.sin(h) * length; z -= Math.cos(h) * length; s += length;
    wings.push({
      index: wi, name: group.name, isStudio: group.isStudio, works: group.works,
      sStart: wi === 0 ? 0 : bendMid, sEnd: s, signS: wi === 0 ? Math.min(straightStart + 5.6, straightStart + length - 1) : bendMid,
      firstStop: straightStart + leadIn, firstHanging, bendSigma,
    });
  });
  // sEnd of each wing = next wing's bend midpoint
  wings.forEach((wing, i) => { if (i < wings.length - 1) wing.sEnd = wings[i + 1].sStart; });
  const length = s;

  const pointAt = (sample: number): PathPoint => {
    if (!pieces.length) return { x: 0, z: -sample, h: 0 };
    let piece = pieces[pieces.length - 1];
    if (sample <= 0) piece = pieces[0];
    else for (const candidate of pieces) { if (sample < candidate.s0 + candidate.length) { piece = candidate; break; } }
    const u = sample - piece.s0;
    if (piece.kind === "straight") {
      return { x: piece.x0 + Math.sin(piece.h0) * u, z: piece.z0 - Math.cos(piece.h0) * u, h: piece.h0 };
    }
    const hh = piece.h0 + (piece.sigma * u) / piece.radius;
    return {
      x: piece.x0 - piece.sigma * piece.radius * (Math.cos(hh) - Math.cos(piece.h0)),
      z: piece.z0 - piece.sigma * piece.radius * (Math.sin(hh) - Math.sin(piece.h0)),
      h: hh,
    };
  };

  const wallPoint: Layout["wallPoint"] = (sample, wallSide, inset) => {
    const p = pointAt(sample);
    const rx = Math.cos(p.h); const rz = Math.sin(p.h);
    const d = wallSide * (hw - inset);
    return { x: p.x + rx * d, z: p.z + rz * d, nx: -wallSide * rx, nz: -wallSide * rz, h: p.h };
  };

  const wingAt = (sample: number) => {
    for (const wing of wings) if (sample < wing.sEnd) return wing.index;
    return Math.max(0, wings.length - 1);
  };

  return { wings, pieces, hangings, length, pointAt, wallPoint, wingAt };
}
