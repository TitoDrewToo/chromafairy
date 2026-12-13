// Flow Gallery engine: a three.js corridor with bends, palette-driven flowing surfaces and
// static framed paintings. Framework-free; the React wrapper (flow-gallery.tsx) owns the UI.
import * as THREE from "three";
import { getArtworkTransformUrl } from "../../lib/catalogue";
import { blendPalettes, DEFAULT_PALETTE, extractSwatches, type RGB, type Swatch } from "../../lib/flow-gallery/palette";
import { CORRIDOR, type Hanging, type Layout } from "../../lib/flow-gallery/layout";
import { BACKDROP_FRAGMENT, BACKDROP_VERTEX, DUST_FRAGMENT, DUST_VERTEX, PAINTING_FRAGMENT, PAINTING_VERTEX } from "./shaders";
import { CLOUD_AMOUNT, CLOUD_DRIFT, CLOUD_PARALLAX, CLOUD_SCALE, DUST_LANES, FILAMENT_AMOUNT, FLOOR_DARKNESS, FLOOR_REFLECTION, PAINTING_FLOW_AMPLITUDE, SCROLL_DIRECTION, SHOW_WELCOME_SIGN, SKY_BRIGHTNESS, SKY_SATURATION, SPARKLE_STARS, STAR_DENSITY, WALK_RESPONSE, WALK_SENSITIVITY, WARP_ON_WALK, WATER_AGITATION, WATER_RIPPLE_STRENGTH } from "./tuning";

export type EngineState = { wing: number; focus: number };

export type EngineOptions = {
  canvas: HTMLCanvasElement;
  root: HTMLElement; // receives wheel / drag input
  layout: Layout;
  mobile: boolean;
  reducedMotion: boolean;
  onState: (state: EngineState) => void;
  onHover: (hover: { index: number; x: number; y: number } | null) => void;
  onFocus: (index: number) => void; // painting the camera has moved in on (-1 = walking)
  onPiece: (pos: { x: number; y: number } | null) => void; // screen anchor for the "View piece" button
  onReady: () => void;
  onFail: (error: unknown) => void;
};

export type FlowGalleryController = {
  dispose: () => void;
  step: (dir: 1 | -1) => void;
  goToWing: (wing: number, dir?: 1 | -1) => void;
  goToStart: () => void;
  goToEnd: () => void;
  setInteractive: (on: boolean) => void;
  /** Index of the painting shown in the Look closer overlay (-1 for none); that wall painting eases to still. */
  setViewing: (index: number) => void;
  /** Leave the framed painting and return to the corridor. */
  exitFocus: () => void;
};

const FOG_HEX = 0x0b0a0c;
const MAX_TEXTURE = 2048;
const HANG_Y = CORRIDOR.hangY;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smoothstep = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

type Painting = {
  hang: Hanging;
  aspect: number;
  baseHeight: number;
  frame: THREE.Mesh;
  art: THREE.Mesh;
  halo: THREE.Mesh;
  shade: THREE.Mesh;
  meshes: Array<{ art: THREE.Mesh; frame: THREE.Mesh; halo: THREE.Mesh; shade: THREE.Mesh; k: number }>;
  material: THREE.ShaderMaterial;
  amp: number;
  glow: THREE.Vector3;
  texture: THREE.Texture | null;
  state: "idle" | "queued" | "loading" | "loaded" | "failed";
  fade: number;
  hover: number;
  hasImage: boolean;
};

function lengthInCm(work: Hanging["work"]) {
  const longest = Math.max(work.width ?? 0, work.height ?? 0);
  return work.dimension_unit === "in" ? longest * 2.54 : longest;
}

function buildSurfaces(layout: Layout, periods: number) {
  const hw = CORRIDOR.halfWidth; const H = CORRIDOR.height;
  const pos: number[] = []; const uvs: number[] = []; const aS: number[] = []; const aKind: number[] = []; const index: number[] = [];
  const vert = (x: number, y: number, z: number, u: number, v: number, s: number, kind: number) => { pos.push(x, y, z); uvs.push(u, v); aS.push(s); aKind.push(kind); return pos.length / 3 - 1; };
  // floor lives in its own geometry, in the mesh-local plane (x, -z) so a -90deg X rotation lays it flat
  const fpos: number[] = []; const fidx: number[] = []; const fS: number[] = []; const fD: number[] = []; const fR: number[] = [];
  let baseL = 0; let baseR = 0; let baseC = 0;
  let prev: number | null = null; let fprev: number | null = null;
  const row = (s: number, uL: number, uR: number, uC: number) => {
    const p = layout.pointAt(s); const rx = Math.cos(p.h); const rz = Math.sin(p.h);
    const lx = p.x - rx * hw; const lz = p.z - rz * hw; const px = p.x + rx * hw; const pz = p.z + rz * hw;
    const b = pos.length / 3;
    vert(lx, 0, lz, uL, 0, s, 0); vert(lx, H, lz, uL, H, s, 0);
    vert(px, 0, pz, uR, 0, s, 0); vert(px, H, pz, uR, H, s, 0);
    vert(lx, H, lz, uC, -hw, s, 1); vert(px, H, pz, uC, hw, s, 1);
    if (prev !== null) for (const [a, c] of [[0, 1], [2, 3], [4, 5]]) index.push(prev + a, prev + c, b + c, prev + a, b + c, b + a);
    prev = b;
    const fb = fpos.length / 3;
    fpos.push(lx, -lz, 0, px, -pz, 0); fS.push(s, s); fD.push(-hw, hw); fR.push(rx, rz, rx, rz);
    if (fprev !== null) fidx.push(fprev, fprev + 1, fb + 1, fprev, fb + 1, fb);
    fprev = fb;
  };
  layout.unrolledPieces(periods).forEach((piece, pi) => {
    const n = piece.kind === "arc" ? Math.ceil(piece.length / 0.6) : Math.max(1, Math.ceil(piece.length / 6));
    const fL = piece.kind === "arc" ? (piece.radius + piece.sigma * hw) / piece.radius : 1;
    const fR = piece.kind === "arc" ? (piece.radius - piece.sigma * hw) / piece.radius : 1;
    for (let i = 0; i <= n; i += 1) {
      if (i === 0 && pi > 0) continue; // shared with previous piece's last row
      const local = (piece.length * i) / n;
      row(piece.s0 + local, baseL + local * fL, baseR + local * fR, baseC + local);
    }
    baseL += piece.length * fL; baseR += piece.length * fR; baseC += piece.length;
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("aS", new THREE.Float32BufferAttribute(aS, 1));
  geometry.setAttribute("aKind", new THREE.Float32BufferAttribute(aKind, 1));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  const floor = new THREE.BufferGeometry();
  floor.setAttribute("position", new THREE.Float32BufferAttribute(fpos, 3));
  floor.setAttribute("aS", new THREE.Float32BufferAttribute(fS, 1));
  floor.setAttribute("aD", new THREE.Float32BufferAttribute(fD, 1));
  floor.setAttribute("aRight", new THREE.Float32BufferAttribute(fR, 2));
  floor.setIndex(fidx);
  floor.computeBoundingSphere();
  return { geometry, floor };
}

function makeHaloTexture() {
  const size = 128; const c = document.createElement("canvas"); c.width = c.height = size;
  const ctx = c.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, "rgba(255,250,244,0.85)"); g.addColorStop(0.45, "rgba(252,246,240,0.32)"); g.addColorStop(1, "rgba(250,244,238,0)"); // near-neutral: a warm halo reads brown on the dark sky
    ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(c); texture.colorSpace = THREE.SRGBColorSpace; return texture;
}

// The site's fonts come from next/font (app/fonts.ts) under generated family names, exposed as CSS variables.
const fontFamily = (variable: string, fallback: string) => {
  const value = typeof document === "undefined" ? "" : getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
  return value ? `${value}, ${fallback}` : fallback;
};

async function makeLabelTexture(kicker: string, title: string) {
  const serif = fontFamily("--font-cormorant", "Georgia, serif");
  const sans = fontFamily("--font-jost", "system-ui, sans-serif");
  try { await Promise.race([Promise.all([document.fonts.load(`400 80px ${serif}`), document.fonts.load(`400 26px ${sans}`)]), new Promise((r) => setTimeout(r, 1500))]); } catch { /* fall back to system fonts */ }
  const c = document.createElement("canvas"); c.width = 1024; c.height = 256;
  const ctx = c.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(512, 128, 10, 512, 128, 470);
    g.addColorStop(0, "rgba(20,16,12,0.5)"); g.addColorStop(1, "rgba(20,16,12,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, 1024, 256);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    (ctx as unknown as { letterSpacing?: string }).letterSpacing = "9px";
    ctx.fillStyle = "rgba(231,206,150,0.95)"; ctx.font = `400 26px ${sans}`;
    ctx.fillText(kicker.toUpperCase(), 512, 70);
    (ctx as unknown as { letterSpacing?: string }).letterSpacing = "1px";
    let size = 92; ctx.font = `400 ${size}px ${serif}`;
    while (ctx.measureText(title).width > 900 && size > 36) { size -= 4; ctx.font = `400 ${size}px ${serif}`; }
    ctx.shadowColor = "rgba(255,226,170,0.55)"; ctx.shadowBlur = 22; ctx.fillStyle = "#f7ecd6";
    ctx.fillText(title, 512, 150);
  }
  const texture = new THREE.CanvasTexture(c); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4; return texture;
}

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image(); img.crossOrigin = "anonymous"; img.decoding = "async";
    img.onload = () => resolve(img); img.onerror = () => reject(new Error("artwork failed to load"));
    img.src = url;
  });
}

export function createFlowGallery(options: EngineOptions): FlowGalleryController {
  const { canvas, root, layout, mobile, reducedMotion, onState, onHover, onFocus, onPiece, onReady, onFail } = options;
  const hw = CORRIDOR.halfWidth;
  const disposables: Array<{ dispose: () => void }> = [];
  const cleanups: Array<() => void> = [];
  let disposed = false; let raf = 0;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, alpha: false, powerPreference: "high-performance" });
  const maxRatio = mobile ? 1.25 : 1.5;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxRatio));
  renderer.setClearColor(FOG_HEX, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(FOG_HEX, 7, 30);
  const camera = new THREE.PerspectiveCamera(58, 1, 0.08, 70);

  // ---- palettes ----------------------------------------------------------------------------
  const swatchCache = new Map<string, Swatch[]>();
  const target: RGB[][] = layout.wings.map(() => DEFAULT_PALETTE.map((c) => [...c] as RGB));
  const shown: THREE.Vector3[][] = layout.wings.map(() => DEFAULT_PALETTE.map((c) => new THREE.Vector3(...c)));
  const refreshWing = (wing: number) => {
    const sets = layout.wings[wing].works.map((w) => swatchCache.get(w.id)).filter((s): s is Swatch[] => Boolean(s));
    target[wing] = blendPalettes(sets);
  };

  // ---- shared uniforms ----------------------------------------------------------------------
  const timeU = { value: 0 };
  const fogColor = new THREE.Vector3(((FOG_HEX >> 16) & 255) / 255, ((FOG_HEX >> 8) & 255) / 255, (FOG_HEX & 255) / 255);
  const fogRange = new THREE.Vector2(7, 30);
  const flowU = { value: reducedMotion ? 0 : 1 };
  const waterTimeU = { value: 0 }; // water clock (advances faster while agitated)
  const agitU = { value: 0 };
  const warpU = { value: 0 };   // warp streak strength (walking only)
  const warpTU = { value: 0 };  // warp clock: advances with signed walking speed, so streaks rush out (or in, walking back)
  const LOOP = layout.length;
  const GHOST = 36; // how far beyond the seam the hall is duplicated (a little more than the fog distance)
  const PERIODS = Math.max(1, Math.ceil(GHOST / LOOP));
  const circ = (d: number) => d - LOOP * Math.round(d / LOOP); // shortest signed distance along the loop
  const nWings = layout.wings.length;
  const wingDist = (a: number, b: number) => { const d = Math.abs(a - b); return Math.min(d, nWings - d); };
  // Everything the deep sky needs (the backdrop draws both the sky dome and the water plane with its mirror).
  // The sky depends on view direction; the cloud layers are offset by the visitor's continuous travel (uDisp), which
  // never jumps at the loop seam, so near wisps stream past faster than far clouds.
  const skyUniforms = {
    uTime: timeU, uFlow: flowU, uSB: { value: 0 }, uDir: { value: 1 }, uSoft: { value: 3.4 },
    uA: { value: shown[0] }, uB: { value: shown[Math.min(1, shown.length - 1)] },
    uSat: { value: SKY_SATURATION }, uBright: { value: SKY_BRIGHTNESS }, uCloud: { value: CLOUD_AMOUNT }, uCloudScale: { value: CLOUD_SCALE },
    uFilament: { value: FILAMENT_AMOUNT }, uFilOct: { value: mobile ? 4 : 5 }, uDust: { value: DUST_LANES }, uPara: { value: CLOUD_PARALLAX }, uDrift: { value: CLOUD_DRIFT },
    uStars: { value: STAR_DENSITY }, uSparkle: { value: SPARKLE_STARS },
    uWarp: warpU, uWarpT: warpTU, uFwd: { value: new THREE.Vector3(0, 0, -1) }, uDisp: { value: new THREE.Vector3() },
  };

  // ---- corridor walls: never drawn (no corridor box), kept only so hit-testing around bends is unchanged ----
  // (three's Raycaster ignores `visible`, so an invisible wall still blocks a painting hidden behind a bend)
  const built = buildSurfaces(layout, PERIODS); built.floor.dispose(); disposables.push(built.geometry);
  const surfaceMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }); disposables.push(surfaceMaterial);
  const surfaces = new THREE.Mesh(built.geometry, surfaceMaterial); surfaces.visible = false; surfaces.frustumCulled = false; scene.add(surfaces);

  // ---- backdrop: one continuous sky dome + an infinite black water plane (mirror: sky and the nearest paintings) ----
  const mirror = {
    uPC: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) }, uPS: { value: Array.from({ length: 4 }, () => new THREE.Vector3(1, 1, 0)) },
    uPHas: { value: [0, 0, 0, 0] }, uGlowCol: { value: Array.from({ length: 4 }, () => new THREE.Vector3(1, 0.85, 0.6)) },
    uPT0: { value: null as THREE.Texture | null }, uPT1: { value: null as THREE.Texture | null }, uPT2: { value: null as THREE.Texture | null }, uPT3: { value: null as THREE.Texture | null },
  };
  const floorMaterial = new THREE.ShaderMaterial({
    vertexShader: BACKDROP_VERTEX, fragmentShader: BACKDROP_FRAGMENT, side: THREE.BackSide, depthTest: false, depthWrite: false,
    uniforms: { ...skyUniforms, ...mirror, uM: { value: 0 }, uRipple: { value: WATER_RIPPLE_STRENGTH }, uReflect: { value: FLOOR_REFLECTION }, uDark: { value: FLOOR_DARKNESS }, uWalk: { value: 0 }, uWaterT: waterTimeU, uAgit: agitU, uAgitScale: { value: WATER_AGITATION } },
  });
  const domeGeo = new THREE.SphereGeometry(40, 48, 24); disposables.push(floorMaterial, domeGeo);
  const backdrop = new THREE.Mesh(domeGeo, floorMaterial); backdrop.renderOrder = -10; backdrop.frustumCulled = false; scene.add(backdrop);

  // ---- paintings ---------------------------------------------------------------------------
  const planeGeo = new THREE.PlaneGeometry(1, 1); const boxGeo = new THREE.BoxGeometry(1, 1, 1); disposables.push(planeGeo, boxGeo);
  const haloTexture = makeHaloTexture(); disposables.push(haloTexture);
  const shadeTexture = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const ctx = c.getContext("2d"); if (ctx) { const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, "rgba(4,3,5,0.94)"); g.addColorStop(0.6, "rgba(4,3,5,0.7)"); g.addColorStop(1, "rgba(5,4,6,0)"); ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128); } return new THREE.CanvasTexture(c); })(); disposables.push(shadeTexture);
  const frameMaterial = new THREE.MeshBasicMaterial({ color: 0x2b2118 }); disposables.push(frameMaterial);
  const paintingBase = new THREE.Vector3(0x3a / 255, 0x34 / 255, 0x2c / 255);
  const artInfo = new Map<THREE.Object3D, { index: number; k: number }>();
  const paintings: Painting[] = layout.hangings.map((hang) => {
    const material = new THREE.ShaderMaterial({
      vertexShader: PAINTING_VERTEX, fragmentShader: PAINTING_FRAGMENT, defines: { OCT: 3 },
      uniforms: { uTex: { value: null }, uTexRes: { value: new THREE.Vector2(1, 1) }, uTime: timeU, uAmp: { value: 0 }, uFade: { value: 0 }, uBright: { value: 1 }, uHas: { value: 0 }, uBase: { value: paintingBase }, uFog: { value: fogColor }, uFogRange: { value: fogRange } },
    }); disposables.push(material);
    const haloMaterial = new THREE.MeshBasicMaterial({ map: haloTexture, color: 0xf3f1ff, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }); disposables.push(haloMaterial);
    const shadeMaterial = new THREE.MeshBasicMaterial({ map: shadeTexture, transparent: true, depthWrite: false, fog: false }); disposables.push(shadeMaterial);
    // one set of meshes per copy of the hall that is in view (the loop is duplicated past the seam; all copies share materials)
    const spawn = (k: number) => {
      const art = new THREE.Mesh(planeGeo, material);
      const frame = new THREE.Mesh(boxGeo, frameMaterial);
      const halo = new THREE.Mesh(planeGeo, haloMaterial);
      const shade = new THREE.Mesh(planeGeo, shadeMaterial);
      const place = (mesh: THREE.Mesh, inset: number) => { const p = layout.wallPoint(hang.s + k * LOOP, hang.side, inset); mesh.position.set(p.x, HANG_Y, p.z); mesh.rotation.y = Math.atan2(p.nx, p.nz); };
      place(art, 0.074); place(frame, 0.036); place(halo, 0.012); place(shade, 0.006); shade.renderOrder = 1; halo.renderOrder = 2;
      scene.add(shade, halo, frame, art);
      artInfo.set(art, { index: hang.index, k });
      return { art, frame, halo, shade, k };
    };
    const meshes = [spawn(0)];
    for (let k = -PERIODS; k <= PERIODS; k += 1) { const at = hang.s + k * LOOP; if (k !== 0 && at > -GHOST && at < LOOP + GHOST) meshes.push(spawn(k)); }
    const { art, frame, halo, shade } = meshes[0];
    const w = hang.work;
    const aspect = w.width && w.height ? clamp(w.width / w.height, 0.4, 2.6) : 0.8;
    const cm = lengthInCm(w);
    const painting: Painting = { hang, aspect, baseHeight: cm ? clamp(0.88 + cm / 400, 0.9, 1.1) * 1.45 : 1.45, frame, art, halo, meshes, material, texture: null, amp: 0, glow: new THREE.Vector3(1, 0.85, 0.6), shade, state: "idle", fade: 0, hover: 0, hasImage: Boolean(w.images[0]?.storage_path) };
    fit(painting);
    if (!painting.hasImage) painting.state = "failed";
    return painting;
  });
  function fit(p: Painting) {
    let h = p.baseHeight; let w = h * p.aspect; if (w > 2.1) { w = 2.1; h = w / p.aspect; }
    p.meshes.forEach((m) => { m.art.scale.set(w, h, 1); m.frame.scale.set(w + 0.12, h + 0.12, 0.07); m.halo.scale.set(w * 2.1 + 0.9, h * 2.1 + 0.9, 1); m.shade.scale.set(w * 2.7 + 1.6, h * 2.7 + 1.6, 1); });
  }

  // ---- hanging signs -----------------------------------------------------------------------
  const labelMeshes: THREE.Mesh[] = [];
  layout.wings.forEach((wing) => {
    if (wing.index === 0 && !SHOW_WELCOME_SIGN) return; // the opening sign is off (tuning.ts); later wings keep their "Entering" signs
    void makeLabelTexture(wing.index === 0 ? "Welcome · Chroma Fairy" : "Entering", wing.name).then((texture) => {
      if (disposed) { texture.dispose(); return; }
      disposables.push(texture);
      const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }); disposables.push(material);
      for (let k = -PERIODS; k <= PERIODS; k += 1) {
        const at = wing.signS + k * LOOP; if (at < -GHOST || at > LOOP + GHOST) continue;
        const mesh = new THREE.Mesh(planeGeo, material); mesh.scale.set(4.2, 1.05, 1);
        const p = layout.pointAt(at); mesh.position.set(p.x, 3.05, p.z); mesh.rotation.y = -p.h;
        scene.add(mesh); labelMeshes.push(mesh);
      }
    });
  });

  // ---- starlight: warm, slow, firefly-like points that twinkle now and then --------------------
  const DUST_WINDOW = 34;
  const dustCount = reducedMotion ? 0 : mobile ? 90 : 220;
  const dustPos = new Float32Array(dustCount * 3);
  const dustSeeds = Array.from({ length: dustCount }, () => ({ s: Math.random() * DUST_WINDOW, lat: (Math.random() * 2 - 1) * (hw - 0.3), y: 0.3 + Math.random() * (CORRIDOR.height - 0.7), spd: 0.08 + Math.random() * 0.16, ph: Math.random() * 6.28, amp: 0.15 + Math.random() * 0.35 }));
  const dustGeometry = new THREE.BufferGeometry(); dustGeometry.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
  dustGeometry.setAttribute("aPhase", new THREE.BufferAttribute(Float32Array.from(dustSeeds, (d) => d.ph / 6.28), 1)); dustGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const dustMaterial = new THREE.ShaderMaterial({ vertexShader: DUST_VERTEX, fragmentShader: DUST_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: timeU, uSize: { value: mobile ? 0.11 : 0.09 }, uScale: { value: 400 } } });
  disposables.push(dustGeometry, dustMaterial);
  const dust = new THREE.Points(dustGeometry, dustMaterial); dust.frustumCulled = false; if (dustCount) scene.add(dust);
  const updateDust = (time: number) => {
    const baseU = sCur + wraps * LOOP - 6; // continuous across the loop seam, so the dust never jumps
    for (let i = 0; i < dustCount; i += 1) {
      const d = dustSeeds[i];
      const along = d.s + time * d.spd;
      const s = sCur - 6 + (((along - baseU) % DUST_WINDOW) + DUST_WINDOW) % DUST_WINDOW;
      const p = layout.pointAt(s); const rx = Math.cos(p.h); const rz = Math.sin(p.h);
      const lat = d.lat + Math.sin(time * 0.21 + d.ph) * d.amp;
      dustPos[i * 3] = p.x + rx * lat; dustPos[i * 3 + 1] = d.y + Math.sin(time * 0.33 + d.ph * 2) * d.amp * 0.7; dustPos[i * 3 + 2] = p.z + rz * lat;
    }
    dustGeometry.attributes.position.needsUpdate = true;
  };

  // ---- texture loading by proximity ---------------------------------------------------------
  const queue: Painting[] = []; let inflight = 0;
  const swatchesFrom = (img: HTMLImageElement) => {
    try {
      const c = document.createElement("canvas"); c.width = c.height = 16;
      const ctx = c.getContext("2d", { willReadFrequently: true }); if (!ctx) return null;
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high"; ctx.drawImage(img, 0, 0, 16, 16);
      return extractSwatches(ctx.getImageData(0, 0, 16, 16).data, 5);
    } catch { return null; }
  };
  const startLoad = async (p: Painting) => {
    p.state = "loading"; inflight += 1;
    try {
      const image = p.hang.work.images[0];
      const img = await loadImage(getArtworkTransformUrl(image.storage_path, 1280));
      if (disposed) return;
      const swatches = swatchCache.get(p.hang.work.id) ?? swatchesFrom(img);
      if (swatches?.length) { swatchCache.set(p.hang.work.id, swatches); refreshWing(p.hang.wing); }
      let source: TexImageSource = img;
      const big = Math.max(img.naturalWidth, img.naturalHeight);
      if (big > MAX_TEXTURE) {
        const c = document.createElement("canvas"); const k = MAX_TEXTURE / big;
        c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height); source = c;
      }
      const texture = new THREE.Texture(source as HTMLImageElement); texture.colorSpace = THREE.NoColorSpace; // shader writes raw sRGB, so skip hardware decode
      texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy()); texture.needsUpdate = true;
      p.texture = texture; p.material.uniforms.uTex.value = texture; p.material.uniforms.uTexRes.value.set(img.naturalWidth, img.naturalHeight); p.material.uniforms.uHas.value = 1; p.fade = 0;
      if (swatches?.length) { const top = swatches.reduce((best, sw) => (sw.weight * (0.3 + Math.max(...sw.rgb) - Math.min(...sw.rgb)) > best.weight * (0.3 + Math.max(...best.rgb) - Math.min(...best.rgb)) ? sw : best), swatches[0]); p.glow.set(top.rgb[0] * 0.7 + 0.3, top.rgb[1] * 0.7 + 0.25, top.rgb[2] * 0.7 + 0.15); }
      p.aspect = img.naturalWidth / Math.max(1, img.naturalHeight); fit(p);
      p.state = "loaded";
    } catch { p.state = "failed"; } finally { inflight -= 1; pump(); }
  };
  const pump = () => {
    while (!disposed && inflight < 3 && queue.length) {
      queue.sort((a, b) => Math.abs(circ(a.hang.s - sCur)) - Math.abs(circ(b.hang.s - sCur)));
      const next = queue.shift(); if (next && next.state === "queued") void startLoad(next);
    }
  };
  const releaseTexture = (p: Painting) => {
    p.texture?.dispose(); p.texture = null; p.material.uniforms.uTex.value = null; p.material.uniforms.uHas.value = 0; p.state = "idle"; p.fade = 0;
  };
  const maintain = (wing: number) => {
    paintings.forEach((p) => {
      const d = wingDist(p.hang.wing, wing);
      if (d <= 1) { if (p.state === "idle" && p.hasImage) { p.state = "queued"; queue.push(p); } }
      else if (d >= 3 && p.state === "loaded") releaseTexture(p);
    });
    pump();
  };

  // ---- navigation ---------------------------------------------------------------------------
  let sCur = 0; let sTarget = 0; let wraps = 0; let interactive = true; let viewing = -1;
  const lookCur = new THREE.Vector3(); let lookInit = false;
  const stops = [-1, 0, 1].flatMap((k) => layout.hangings.map((h) => h.s + k * LOOP)).sort((a, b) => a - b);
  const step = (dir: 1 | -1) => {
    leaveFocus();
    if (dir > 0) sTarget = stops.find((st) => st > sTarget + 0.35) ?? sTarget + 4;
    else sTarget = [...stops].reverse().find((st) => st < sTarget - 0.35) ?? sTarget - 4;
  };
  const nudge = (ds: number) => { sTarget = clamp(sTarget + ds, sCur - 14 * WALK_SENSITIVITY, sCur + 14 * WALK_SENSITIVITY); };
  const copyNear = (s0: number, ref: number) => s0 + LOOP * Math.round((ref - s0) / LOOP);
  const onWheel = (event: WheelEvent) => {
    if (!interactive || (event.target as HTMLElement | null)?.closest("[data-cf-overlay]")) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 24 : event.deltaMode === 2 ? 400 : 1;
    const delta = clamp((Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX) * unit, -160, 160);
    if (focusIndex >= 0) leaveFocus();
    nudge(delta * 0.011 * WALK_SENSITIVITY * SCROLL_DIRECTION);
  };

  const arts = paintings.flatMap((p) => p.meshes.map((m) => m.art));
  let pickK = 0;
  const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2();
  // The first thing under the pointer; paintings only count when nothing (a wall around a bend) is in front.
  const pick = (cx: number, cy: number) => {
    const rect = root.getBoundingClientRect(); if (!rect.width || !rect.height) return -1;
    ndc.set(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
    camera.updateMatrixWorld(); ray.setFromCamera(ndc, camera); ray.far = 14;
    const hit = ray.intersectObjects([surfaces, ...arts], false)[0];
    const info = hit ? artInfo.get(hit.object) : undefined;
    pickK = info?.k ?? 0;
    return info ? info.index : -1;
  };

  let focusIndex = -1; let focusK = 0; let focusBlend = 0; let pieceClock = 0;
  const focusPos = new THREE.Vector3(); const focusLook = new THREE.Vector3();
  const enterFocus = (index: number, k: number) => {
    const p = paintings[index]; const h = p.hang; const aw = p.art.scale.x; const ah = p.art.scale.y;
    const tanV = Math.tan((camera.fov * Math.PI) / 360);
    const dist = clamp(Math.max(ah / 2 / tanV, aw / 2 / (tanV * camera.aspect)) * 1.35, 1.4, CORRIDOR.halfWidth * 2 - 0.5);
    const cp = layout.wallPoint(h.s + k * LOOP, h.side, dist);
    focusPos.set(cp.x, HANG_Y, cp.z);
    const wp = layout.wallPoint(h.s + k * LOOP, h.side, 0.07); focusLook.set(wp.x, HANG_Y, wp.z);
    focusIndex = index; focusK = k; setHover(-1, 0, 0); onFocus(index);
  };
  const leaveFocus = () => { if (focusIndex < 0) return; focusIndex = -1; onFocus(-1); onPiece(null); };
  let drag: { id: number; sx: number; sy: number; x: number; y: number; t: number; v: number; moved: boolean } | null = null;
  let hoverIndex = -1; let hoverX = 0; let hoverY = 0; let lastPick = 0;
  const mouse = { x: 0, y: 0, on: false };
  const setHover = (index: number, x: number, y: number) => {
    if (index === hoverIndex && Math.abs(x - hoverX) < 2 && Math.abs(y - hoverY) < 2) return;
    if (index !== hoverIndex) root.style.cursor = index >= 0 ? "pointer" : "";
    hoverIndex = index; hoverX = x; hoverY = y;
    onHover(index >= 0 ? { index, x: x - root.getBoundingClientRect().left, y: y - root.getBoundingClientRect().top } : null);
  };
  const onDown = (event: PointerEvent) => {
    if (!interactive || event.button !== 0 || (event.target as HTMLElement).closest("button, a, [data-cf-overlay]")) return;
    drag = { id: event.pointerId, sx: event.clientX, sy: event.clientY, x: event.clientX, y: event.clientY, t: performance.now(), v: 0, moved: false };
  };
  const onMove = (event: PointerEvent) => {
    if (!interactive) return;
    if (event.pointerType === "mouse" && !drag) {
      const rect = root.getBoundingClientRect();
      mouse.x = ((event.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1; mouse.y = ((event.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1; mouse.on = true;
      const now = performance.now();
      if (now - lastPick > 70 && !(event.target as HTMLElement).closest("button, a, [data-cf-overlay]")) { lastPick = now; setHover(pick(event.clientX, event.clientY), event.clientX, event.clientY); }
      return;
    }
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x; const dy = event.clientY - drag.y; drag.x = event.clientX; drag.y = event.clientY;
    if (!drag.moved && Math.hypot(event.clientX - drag.sx, event.clientY - drag.sy) < 7) return;
    if (!drag.moved) { drag.moved = true; setHover(-1, 0, 0); if (focusIndex >= 0) leaveFocus(); }
    const now = performance.now(); const ds = -(Math.abs(dy) > Math.abs(dx) ? dy : dx) * 0.016 * WALK_SENSITIVITY * SCROLL_DIRECTION;
    drag.v = drag.v * 0.6 + (ds / Math.max(0.008, (now - drag.t) / 1000)) * 0.4; drag.t = now;
    nudge(ds);
  };
  const onUp = (event: PointerEvent) => {
    if (!drag || drag.id !== event.pointerId) return;
    const finished = drag; drag = null;
    if (!interactive) return;
    if (!finished.moved) {
      const index = pick(event.clientX, event.clientY);
      if (index < 0) { if (focusIndex >= 0) leaveFocus(); setHover(-1, 0, 0); return; }
      // touch: first tap shows "Look closer" near the piece, second tap moves in. Mouse: hover already showed it.
      if (event.pointerType !== "mouse" && hoverIndex !== index && focusIndex !== index) { setHover(index, event.clientX, event.clientY); return; }
      enterFocus(index, pickK); return;
    }
    if (!reducedMotion && Math.abs(finished.v) > 0.6 && performance.now() - finished.t < 90) nudge(clamp(finished.v * 0.38, -6, 6)); // swipe inertia
  };
  const onLeave = () => { mouse.on = false; setHover(-1, 0, 0); };
  root.addEventListener("wheel", onWheel, { passive: false });
  root.addEventListener("pointerdown", onDown); root.addEventListener("pointerleave", onLeave);
  window.addEventListener("pointermove", onMove); window.addEventListener("pointerup", onUp); window.addEventListener("pointercancel", onUp);
  cleanups.push(() => { root.removeEventListener("wheel", onWheel); root.removeEventListener("pointerdown", onDown); root.removeEventListener("pointerleave", onLeave); window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); window.removeEventListener("pointercancel", onUp); root.style.cursor = ""; });

  // ---- resize / context loss ----------------------------------------------------------------
  const resize = () => {
    const w = Math.max(1, root.clientWidth); const h = Math.max(1, root.clientHeight);
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = camera.aspect < 1 ? 78 : 58; camera.updateProjectionMatrix();
    dustMaterial.uniforms.uScale.value = (h * renderer.getPixelRatio()) / 2;
  };
  const observer = new ResizeObserver(resize); observer.observe(root); cleanups.push(() => observer.disconnect()); resize();
  const onLost = (event: Event) => { event.preventDefault(); onFail(new Error("WebGL context lost")); };
  canvas.addEventListener("webglcontextlost", onLost); cleanups.push(() => canvas.removeEventListener("webglcontextlost", onLost));

  // ---- frame loop ---------------------------------------------------------------------------
  let last = performance.now(); let ratio = Math.min(window.devicePixelRatio || 1, maxRatio); let frames = 0; let frameTime = 0; let throttled = false; let maintainClock = 0; let lastWing = -1; let lastFocus = -2; let reported = false; let elapsed = 0;
  let lowPower = false; let prevS = 0; let walk = 0; let warpLevel = 0;
  const nearestFour = () => { const idx = layout.hangings.map((h, i) => [Math.abs(circ(h.s - sCur)), i] as const).sort((a, b) => a[0] - b[0]).slice(0, 4).map((e) => e[1]); while (idx.length < 4) idx.push(idx[0] ?? 0); return idx; };
  const ahead = new THREE.Vector3(); const paintPos = new THREE.Vector3(); const camPos = new THREE.Vector3();
  const nearestHanging = () => { let best = -1; let bd = Infinity; layout.hangings.forEach((h, i) => { const d = Math.abs(circ(h.s - sCur)); if (d < bd) { bd = d; best = i; } }); return { index: best, dist: bd }; };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (disposed || document.hidden) { last = now; return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now; elapsed += dt;
    sCur += (sTarget - sCur) * (1 - Math.exp(-dt * (reducedMotion ? 16 : WALK_RESPONSE)));
    if (Math.abs(sTarget - sCur) < 0.0005) sCur = sTarget;
    // the hall is a loop: wrapping position (and everything tied to it) is invisible because the hall is duplicated past the seam
    for (let guard = 0; guard < 4 && (sCur >= LOOP || sCur < 0); guard += 1) {
      const dirW = sCur >= LOOP ? -1 : 1;
      sCur += dirW * LOOP; sTarget += dirW * LOOP; prevS += dirW * LOOP; wraps -= dirW;
      lookCur.x += dirW * layout.shift.dx; lookCur.z += dirW * layout.shift.dz;
    }

    const ws = layout.wingState(sCur); const wing = ws.wing;
    const near = nearestHanging(); const focus = near.index >= 0 && near.dist < 1.7 ? near.index : -1;
    if (wing !== lastWing || focus !== lastFocus) { lastWing = wing; lastFocus = focus; onState({ wing, focus }); }
    maintainClock += dt; if (maintainClock > 0.3) { maintainClock = 0; maintain(wing); }

    // palettes: current wing (A) and the neighbour on the nearer side of the junction (B)
    const mid = (ws.ws + ws.we) / 2;
    const forward = sCur >= mid;
    const nb = forward ? (wing + 1) % nWings : (wing - 1 + nWings) % nWings;
    const dir = forward ? 1 : -1;
    const boundary = forward ? ws.we : ws.ws;
    const rate = 1 - Math.exp(-dt * 1.4);
    [wing, nb].forEach((i) => shown[i].forEach((v, c) => v.lerp(new THREE.Vector3(...target[i][c]), rate)));
    skyUniforms.uA.value = shown[wing]; skyUniforms.uB.value = shown[nb]; skyUniforms.uSB.value = boundary; skyUniforms.uDir.value = dir;

    // paintings: live flow while walking (eases to still when viewed / far / low power), shimmer on hover, halos on approach
    paintings.forEach((p, i) => {
      p.hover += ((i === hoverIndex ? 1 : 0) - p.hover) * (1 - Math.exp(-dt * 7));
      const dist = Math.abs(circ(p.hang.s - sCur));
      const wantAmp = reducedMotion || i === viewing || i === focusIndex || dist > (lowPower ? 7 : 15) ? 0 : PAINTING_FLOW_AMPLITUDE;
      p.amp += (wantAmp - p.amp) * (1 - Math.exp(-dt * 2.6));
      if (p.state === "loaded" && p.fade < 1) p.fade = Math.min(1, p.fade + dt * 1.4);
      const pu = p.material.uniforms; pu.uFade.value = p.fade; pu.uBright.value = 1 + 0.07 * p.hover; pu.uAmp.value = p.amp < 0.003 ? 0 : p.amp;
      const prox = 1 - smoothstep(1.2, 6.5, dist);
      const shimmer = reducedMotion ? 0 : 0.035 * Math.sin(elapsed * 1.3 + i * 1.7) + 0.12 * p.hover * (0.6 + 0.4 * Math.sin(elapsed * 5 + i));
      (p.halo.material as THREE.MeshBasicMaterial).opacity = clamp(0.12 + 0.28 * prox + 0.2 * p.hover + shimmer, 0, 1);
      (p.shade.material as THREE.MeshBasicMaterial).opacity = 1 - smoothstep(9, 26, dist); // far vignettes fade: no dark slabs receding down the path
    });
    timeU.value = elapsed;
    // walking: stirs the water (settles over ~2s) and brings on the warp streaks (gone within ~2s of stopping)
    const vel = (sCur - prevS) / Math.max(dt, 0.001);
    const speed = clamp(Math.abs(vel) / 2.4, 0, 1); walk += (speed - walk) * (1 - Math.exp(-dt * 3)); prevS = sCur;
    const rise = walk > agitU.value ? 6 : 0.9;
    agitU.value += (walk - agitU.value) * (1 - Math.exp(-dt * rise));
    warpLevel += (walk - warpLevel) * (1 - Math.exp(-dt * (walk > warpLevel ? 5 : 1.8)));
    warpU.value = reducedMotion || warpLevel < 0.004 ? 0 : warpLevel * WARP_ON_WALK;
    if (!reducedMotion) warpTU.value += clamp(vel / 2.4, -1.5, 1.5) * dt * 1.6;
    if (!reducedMotion) { waterTimeU.value += dt * (1 + 1.6 * agitU.value * WATER_AGITATION); }
    // floor mirror: the four nearest paintings are mirrored (their real texture when loaded, else a glow in their colour)
    floorMaterial.uniforms.uWalk.value = reducedMotion ? 0 : walk;
    floorMaterial.uniforms.uM.value = smoothstep(-skyUniforms.uSoft.value, skyUniforms.uSoft.value, (sCur - boundary) * dir); // wing palette crossfade at the visitor
    nearestFour().forEach((idx, k) => {
      const pp = paintings[idx]; const wp = layout.wallPoint(copyNear(pp.hang.s, sCur), pp.hang.side, 0.07);
      mirror.uPC.value[k].set(wp.x, wp.z, wp.nx, wp.nz); mirror.uPS.value[k].set(pp.art.scale.x, pp.art.scale.y, 1);
      const live = pp.state === "loaded" && pp.texture;
      mirror.uPHas.value[k] = live ? 2 : pp.hasImage ? 1 : 0;
      mirror.uGlowCol.value[k].copy(pp.glow);
      (mirror[`uPT${k}` as "uPT0"] as { value: THREE.Texture | null }).value = live ? pp.texture : null;
    });
    if (dustCount) updateDust(reducedMotion ? 0 : elapsed);
    if (!reducedMotion) labelMeshes.forEach((m, i) => { m.position.y = 3.05 + Math.sin(elapsed * 0.6 + i) * 0.04; });

    // adaptive quality: if the device cannot hold ~35fps, drop filament octaves first, then resolution, then starlight
    frames += 1; frameTime += dt;
    if (frames >= 90) {
      const avg = frameTime / frames; frames = 0; frameTime = 0;
      if (elapsed > 4 && avg > 0.029) {
        lowPower = true;
        if (skyUniforms.uFilOct.value > 3) skyUniforms.uFilOct.value -= 1;
        else if (ratio > 0.75) { ratio = Math.max(0.75, ratio * 0.85); renderer.setPixelRatio(ratio); resize(); }
        else if (!throttled && dustCount) { throttled = true; dustGeometry.setDrawRange(0, Math.floor(dustCount * 0.35)); }
      }
    }

    // camera: faces down the corridor and only follows the path's curve. The one exception is the
    // painting the visitor clicked: then it eases in to frame it, and eases back out when they walk on.
    const p0 = layout.pointAt(sCur); const p1 = layout.pointAt(sCur + 3.4);
    // sky: the warp's vanishing direction is down the corridor
    skyUniforms.uFwd.value.set(Math.sin(p0.h), 0, -Math.cos(p0.h));
    ahead.set(p1.x, CORRIDOR.eye, p1.z);
    camPos.set(p0.x, CORRIDOR.eye, p0.z);
    focusBlend += ((focusIndex >= 0 ? 1 : 0) - focusBlend) * (1 - Math.exp(-dt * (reducedMotion ? 20 : 3.2)));
    if (focusBlend > 0.002) {
      const e = focusBlend * focusBlend * (3 - 2 * focusBlend);
      camPos.lerp(focusPos, e);
      if (focusIndex >= 0) ahead.lerp(focusLook, e); else ahead.lerp(focusLook, e);
    }
    camera.position.copy(camPos); backdrop.position.copy(camPos);
    // continuous travel for the cloud parallax: unwrap the loop (each period is a pure translation by layout.shift)
    skyUniforms.uDisp.value.set(camPos.x + wraps * layout.shift.dx, camPos.y, camPos.z + wraps * layout.shift.dz);
    if (!lookInit) { lookCur.copy(ahead); lookInit = true; } else lookCur.lerp(ahead, 1 - Math.exp(-dt * (reducedMotion ? 20 : 6)));
    camera.lookAt(lookCur);
    // "View piece" anchor: just below the framed painting once the camera has arrived
    pieceClock += dt;
    if (focusIndex >= 0 && focusBlend > 0.9 && pieceClock > 0.05) {
      pieceClock = 0; const pp = paintings[focusIndex]; const wp = layout.wallPoint(pp.hang.s + focusK * LOOP, pp.hang.side, 0.07);
      const v = new THREE.Vector3(wp.x, HANG_Y - pp.art.scale.y / 2 - 0.12, wp.z).project(camera);
      onPiece({ x: ((v.x + 1) / 2) * root.clientWidth, y: ((1 - v.y) / 2) * root.clientHeight });
    }
    renderer.render(scene, camera);
    if (!reported) { reported = true; onReady(); }
  };
  maintain(0);
  raf = requestAnimationFrame(frame);

  return {
    step,
    goToWing: (i, dir) => {
      const base = layout.wings[((i % nWings) + nWings) % nWings].firstStop - 1.2;
      const c0 = copyNear(base, sCur);
      sTarget = dir === 1 ? (c0 < sCur - 0.5 ? c0 + LOOP : c0) : dir === -1 ? (c0 > sCur - 0.5 ? c0 - LOOP : c0) : c0;
    },
    goToStart: () => { sTarget = copyNear(layout.wings[0].firstStop - 1.2, sCur); },
    goToEnd: () => { sTarget = copyNear(layout.hangings[layout.hangings.length - 1].s + 1.5, sCur); },
    setViewing: (index) => { viewing = index; },
    exitFocus: leaveFocus,
    setInteractive: (on) => { interactive = on; if (!on) { drag = null; setHover(-1, 0, 0); } },
    dispose: () => {
      disposed = true; cancelAnimationFrame(raf); cleanups.splice(0).forEach((c) => c());
      paintings.forEach((p) => p.texture?.dispose());
      labelMeshes.forEach((m) => scene.remove(m));
      disposables.forEach((d) => d.dispose());
      scene.clear(); renderer.dispose(); renderer.forceContextLoss();
    },
  };
}
