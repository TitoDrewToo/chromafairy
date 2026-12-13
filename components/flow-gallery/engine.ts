// Flow Gallery engine: a three.js corridor with bends, palette-driven flowing surfaces and
// static framed paintings. Framework-free; the React wrapper (flow-gallery.tsx) owns the UI.
import * as THREE from "three";
import { getArtworkTransformUrl } from "../../lib/catalogue";
import { blendPalettes, DEFAULT_PALETTE, extractSwatches, type RGB, type Swatch } from "../../lib/flow-gallery/palette";
import { CORRIDOR, type Hanging, type Layout } from "../../lib/flow-gallery/layout";
import { createResolutionGovernor } from "../../lib/render-budget";
import { classifyRelease, isDragStart } from "./gesture";
import { BACKDROP_FRAGMENT, BACKDROP_VERTEX, DUST_FRAGMENT, DUST_VERTEX, PAINTING_FRAGMENT, PAINTING_VERTEX } from "./shaders";
import { CLOUD_AMOUNT, CLOUD_DRIFT, CLOUD_PARALLAX, CLOUD_SCALE, DUST_LANES, FILAMENT_AMOUNT, FLOOR_DARKNESS, FLOOR_REFLECTION, PAINTING_FLOW_AMPLITUDE, SCROLL_DIRECTION, SHOW_WELCOME_SIGN, SKY_BRIGHTNESS, SKY_SATURATION, SPARKLE_STARS, STAR_DENSITY, WALK_MAX_LEAD, WALK_MAX_SPEED, WALK_RESPONSE, WALK_SENSITIVITY, WARP_ON_WALK, WATER_AGITATION, WATER_RIPPLE_STRENGTH } from "./tuning";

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
  onTap?: (at: { x: number; y: number }) => void; // a tap/click that is moving in on a painting (for press feedback)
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
    // decode() runs off the main thread; without it the decode happens inside the texture upload, mid-frame
    img.onload = () => { img.decode().catch(() => undefined).then(() => resolve(img)); }; img.onerror = () => reject(new Error("artwork failed to load"));
    img.src = url;
  });
}

export function createFlowGallery(options: EngineOptions): FlowGalleryController {
  const { canvas, root, layout, mobile, reducedMotion, onState, onHover, onFocus, onPiece, onTap, onReady, onFail } = options;
  const hw = CORRIDOR.halfWidth;
  const disposables: Array<{ dispose: () => void }> = [];
  const cleanups: Array<() => void> = [];
  let disposed = false; let raf = 0;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, alpha: false, powerPreference: "high-performance" });
  // Render resolution is capped by total pixels (lib/render-budget.ts), not by devicePixelRatio alone: a big desktop
  // window used to draw ~3x the pixels of a phone. Start inside the budget, climb while frames are fast.
  const governor = createResolutionGovernor(mobile
    ? { budgetPx: 550_000, maxBudgetPx: 900_000, maxRatio: 1.25, minRatio: 0.6 }
    : { budgetPx: 1_100_000, maxBudgetPx: 2_700_000, maxRatio: 1.5, minRatio: 0.6 });
  renderer.setPixelRatio(governor.ratio(root.clientWidth, root.clientHeight, window.devicePixelRatio || 1));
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

  // ---- corridor walls: gone since revision H2 (no corridor box). Nothing invisible blocks picking any more:
  // a painting you can see past a bend can be clicked or tapped (see pick()).

  // ---- backdrop: one continuous sky dome + an infinite black water plane (mirror: sky and the nearest paintings) ----
  const mirror = {
    uPC: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) }, uPS: { value: Array.from({ length: 4 }, () => new THREE.Vector3(1, 1, 0)) },
    uPHas: { value: [0, 0, 0, 0] }, uPW: { value: [0, 0, 0, 0] },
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
  const labelsReady: Array<Promise<void>> = [];
  layout.wings.forEach((wing) => {
    if (wing.index === 0 && !SHOW_WELCOME_SIGN) return; // the opening sign is off (tuning.ts); later wings keep their "Entering" signs
    labelsReady.push(makeLabelTexture(wing.index === 0 ? "Welcome · Chroma Fairy" : "Entering", wing.name).then((texture) => {
      if (disposed) { texture.dispose(); return; }
      disposables.push(texture);
      const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }); disposables.push(material);
      for (let k = -PERIODS; k <= PERIODS; k += 1) {
        const at = wing.signS + k * LOOP; if (at < -GHOST || at > LOOP + GHOST) continue;
        const mesh = new THREE.Mesh(planeGeo, material); mesh.scale.set(4.2, 1.05, 1);
        const p = layout.pointAt(at); mesh.position.set(p.x, 3.05, p.z); mesh.rotation.y = -p.h;
        scene.add(mesh); labelMeshes.push(mesh);
      }
    }));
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
  // load order: what is ahead of the visitor first (behind counts double: it is out of view)
  const aheadRank = (s: number) => { const d = circ(s - sCur); return d < -0.5 ? -d * 2 : Math.abs(d); };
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
      renderer.initTexture(texture); // upload now (behind the splash on first load), not inside a later frame
      p.texture = texture; p.material.uniforms.uTex.value = texture; p.material.uniforms.uTexRes.value.set(img.naturalWidth, img.naturalHeight); p.material.uniforms.uHas.value = 1; p.fade = 0;
      if (swatches?.length) { const top = swatches.reduce((best, sw) => (sw.weight * (0.3 + Math.max(...sw.rgb) - Math.min(...sw.rgb)) > best.weight * (0.3 + Math.max(...best.rgb) - Math.min(...best.rgb)) ? sw : best), swatches[0]); p.glow.set(top.rgb[0] * 0.7 + 0.3, top.rgb[1] * 0.7 + 0.25, top.rgb[2] * 0.7 + 0.15); }
      p.aspect = img.naturalWidth / Math.max(1, img.naturalHeight); fit(p);
      p.state = "loaded";
    } catch { p.state = "failed"; } finally { inflight -= 1; pump(); }
  };
  const pump = () => {
    while (!disposed && inflight < 3 && queue.length) {
      queue.sort((a, b) => aheadRank(a.hang.s) - aheadRank(b.hang.s));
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
  // camera heading is smoothed as a direction, never as a point in space: a look-at point can fall behind a
  // fast-moving camera and spin the view (the old strong-swipe glitch)
  const lookDir = new THREE.Vector3(); const wantDir = new THREE.Vector3(); let lookInit = false;
  let sVel = 0; // walking speed along the path (units/s), capped and eased so strong swipes stay smooth
  const stops = [-1, 0, 1].flatMap((k) => layout.hangings.map((h) => h.s + k * LOOP)).sort((a, b) => a - b);
  const step = (dir: 1 | -1) => {
    leaveFocus();
    if (dir > 0) sTarget = stops.find((st) => st > sTarget + 0.35) ?? sTarget + 4;
    else sTarget = [...stops].reverse().find((st) => st < sTarget - 0.35) ?? sTarget - 4;
  };
  const nudge = (ds: number) => { sTarget = clamp(sTarget + ds, sCur - WALK_MAX_LEAD, sCur + WALK_MAX_LEAD); };
  const copyNear = (s0: number, ref: number) => s0 + LOOP * Math.round((ref - s0) / LOOP);
  const onWheel = (event: WheelEvent) => {
    if (!interactive || (event.target as HTMLElement | null)?.closest("[data-cf-overlay]")) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 24 : event.deltaMode === 2 ? 400 : 1;
    const delta = clamp((Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX) * unit, -160, 160);
    if (focusIndex >= 0) leaveFocus();
    nudge(delta * 0.011 * WALK_SENSITIVITY * SCROLL_DIRECTION);
  };

  // Pick targets: each painting's canvas and its frame (a slightly bigger target, easier to tap). A frame seen from
  // behind (a painting on the far side of a bend) blocks instead of counting, so you cannot click through it.
  const arts = paintings.flatMap((p) => p.meshes.map((m) => m.art));
  const frames = paintings.flatMap((p) => p.meshes.map((m) => m.frame));
  paintings.forEach((p) => p.meshes.forEach((m) => artInfo.set(m.frame, { index: p.hang.index, k: m.k })));
  const pickTargets = [...arts, ...frames]; const frameSet = new Set<THREE.Object3D>(frames);
  const PICK_FAR = 24; // the fog closes at 30; past ~24 a painting is a dim panel
  let pickK = 0;
  const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2(); const toCam = new THREE.Vector3(); const facing = new THREE.Vector3();
  const pickAt = (cx: number, cy: number, rect: DOMRect) => {
    ndc.set(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera); ray.far = PICK_FAR;
    const hit = ray.intersectObjects(pickTargets, false)[0];
    const info = hit ? artInfo.get(hit.object) : undefined;
    if (!hit || !info) return null;
    if (frameSet.has(hit.object)) {
      facing.set(0, 0, 1).applyQuaternion(hit.object.quaternion);
      if (toCam.copy(camera.position).sub(hit.object.position).dot(facing) <= 0) return null; // its back: an occluder
    }
    return info;
  };
  // The painting under a point. Touch also tries a small ring around the finger, so a tap just off the edge counts.
  const TOUCH_RING = [[0, -14], [14, 0], [0, 14], [-14, 0], [10, -10], [10, 10], [-10, 10], [-10, -10]] as const;
  const pick = (cx: number, cy: number, touch = false) => {
    const rect = root.getBoundingClientRect(); if (!rect.width || !rect.height) return -1;
    camera.updateMatrixWorld();
    let info = pickAt(cx, cy, rect);
    if (!info && touch) for (const [ox, oy] of TOUCH_RING) { info = pickAt(cx + ox, cy + oy, rect); if (info) break; }
    pickK = info?.k ?? 0;
    return info ? info.index : -1;
  };

  // Moving in on a painting: a timed ease (gentler and a little longer on touch), so it never lurches. A tap on
  // another painting mid-move glides over to it (the target position is smoothed) instead of jumping.
  const FOCUS_IN_S = reducedMotion ? 0.12 : mobile ? 1.35 : 1.05;
  const FOCUS_OUT_S = reducedMotion ? 0.12 : 0.9;
  let focusIndex = -1; let focusK = 0; let focusT = 0; let pieceClock = 0;
  const focusPos = new THREE.Vector3(); const focusLook = new THREE.Vector3();
  const focusPosCur = new THREE.Vector3(); const focusLookCur = new THREE.Vector3();
  const enterFocus = (index: number, k: number) => {
    const p = paintings[index]; const h = p.hang; const aw = p.art.scale.x; const ah = p.art.scale.y;
    const tanV = Math.tan((camera.fov * Math.PI) / 360);
    const dist = clamp(Math.max(ah / 2 / tanV, aw / 2 / (tanV * camera.aspect)) * 1.35, 1.4, CORRIDOR.halfWidth * 2 - 0.5);
    const cp = layout.wallPoint(h.s + k * LOOP, h.side, dist);
    focusPos.set(cp.x, HANG_Y, cp.z);
    const wp = layout.wallPoint(h.s + k * LOOP, h.side, 0.07); focusLook.set(wp.x, HANG_Y, wp.z);
    if (focusT < 0.001) { focusPosCur.copy(focusPos); focusLookCur.copy(focusLook); }
    if (index !== focusIndex) onPiece(null);
    focusIndex = index; focusK = k; setHover(-1, 0, 0); onFocus(index);
  };
  const leaveFocus = () => { if (focusIndex < 0) return; focusIndex = -1; onFocus(-1); onPiece(null); };
  let drag: { id: number; type: string; sx: number; sy: number; x: number; y: number; t0: number; t: number; v: number; moved: boolean } | null = null;
  let hoverIndex = -1; let hoverX = 0; let hoverY = 0; let lastPick = 0;
  const mouse = { x: 0, y: 0, on: false };
  const setHover = (index: number, x: number, y: number) => {
    if (index === hoverIndex && Math.abs(x - hoverX) < 2 && Math.abs(y - hoverY) < 2) return;
    if (index !== hoverIndex) root.style.cursor = index >= 0 ? "pointer" : "";
    hoverIndex = index; hoverX = x; hoverY = y;
    onHover(index >= 0 ? { index, x: x - root.getBoundingClientRect().left, y: y - root.getBoundingClientRect().top } : null);
  };
  // Anything marked as overlay UI (buttons, links, the caption, the top bar) never starts a walk or a pick.
  const OVERLAY = "button, a, input, select, textarea, [data-cf-overlay], [data-cf-ui]";
  const onOverlay = (event: Event) => Boolean((event.target as Element | null)?.closest?.(OVERLAY));
  const onDown = (event: PointerEvent) => {
    if (!interactive || event.button !== 0 || !event.isPrimary || onOverlay(event)) return;
    const now = performance.now();
    drag = { id: event.pointerId, type: event.pointerType, sx: event.clientX, sy: event.clientY, x: event.clientX, y: event.clientY, t0: now, t: now, v: 0, moved: false };
  };
  const onMove = (event: PointerEvent) => {
    if (!interactive) return;
    if (event.pointerType === "mouse" && !drag) {
      const rect = root.getBoundingClientRect();
      mouse.x = ((event.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1; mouse.y = ((event.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1; mouse.on = true;
      const now = performance.now();
      if (now - lastPick > 70) { lastPick = now; setHover(onOverlay(event) ? -1 : pick(event.clientX, event.clientY), event.clientX, event.clientY); }
      return;
    }
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x; const dy = event.clientY - drag.y; drag.x = event.clientX; drag.y = event.clientY;
    const now = performance.now();
    if (!drag.moved && !isDragStart(drag.type, Math.hypot(event.clientX - drag.sx, event.clientY - drag.sy), now - drag.t0)) return;
    if (!drag.moved) { drag.moved = true; drag.t = now; setHover(-1, 0, 0); if (focusIndex >= 0) leaveFocus(); }
    const ds = -(Math.abs(dy) > Math.abs(dx) ? dy : dx) * 0.016 * WALK_SENSITIVITY * SCROLL_DIRECTION;
    drag.v = drag.v * 0.6 + (ds / Math.max(0.008, (now - drag.t) / 1000)) * 0.4; drag.t = now;
    nudge(ds);
  };
  const release = (event: PointerEvent, cancelled: boolean) => {
    if (!drag || drag.id !== event.pointerId) return;
    const finished = drag; drag = null;
    if (!interactive) return;
    const now = performance.now();
    const kind = classifyRelease({ pointerType: finished.type, dragged: finished.moved, distance: Math.hypot(event.clientX - finished.sx, event.clientY - finished.sy), durationMs: now - finished.t0, cancelled });
    if (kind === "drag") {
      if (!cancelled && !reducedMotion && Math.abs(finished.v) > 0.6 && now - finished.t < 90) nudge(clamp(finished.v * 0.38, -6, 6)); // swipe inertia
      return;
    }
    if (kind !== "tap") return;
    const touch = finished.type !== "mouse";
    const index = pick(finished.sx, finished.sy, touch); // where the press began: the finger may have wobbled
    if (index < 0) { if (focusIndex >= 0) leaveFocus(); setHover(-1, 0, 0); return; }
    // One tap or click moves in. (Mouse: hovering already showed "Look closer"; touch has no hover step.)
    onTap?.({ x: finished.sx - root.getBoundingClientRect().left, y: finished.sy - root.getBoundingClientRect().top });
    enterFocus(index, pickK);
  };
  const onUp = (event: PointerEvent) => release(event, false);
  const onCancel = (event: PointerEvent) => release(event, true);
  const onLeave = () => { mouse.on = false; setHover(-1, 0, 0); };
  root.addEventListener("wheel", onWheel, { passive: false });
  root.addEventListener("pointerdown", onDown); root.addEventListener("pointerleave", onLeave);
  window.addEventListener("pointermove", onMove); window.addEventListener("pointerup", onUp); window.addEventListener("pointercancel", onCancel);
  cleanups.push(() => { root.removeEventListener("wheel", onWheel); root.removeEventListener("pointerdown", onDown); root.removeEventListener("pointerleave", onLeave); window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); window.removeEventListener("pointercancel", onCancel); root.style.cursor = ""; });

  // ---- resize / context loss ----------------------------------------------------------------
  const resize = () => {
    const w = Math.max(1, root.clientWidth); const h = Math.max(1, root.clientHeight);
    renderer.setPixelRatio(governor.ratio(w, h, window.devicePixelRatio || 1));
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = camera.aspect < 1 ? 78 : 58; camera.updateProjectionMatrix();
    dustMaterial.uniforms.uScale.value = (h * renderer.getPixelRatio()) / 2;
  };
  const observer = new ResizeObserver(resize); observer.observe(root); cleanups.push(() => observer.disconnect()); resize();
  const onLost = (event: Event) => { event.preventDefault(); onFail(new Error("WebGL context lost")); };
  canvas.addEventListener("webglcontextlost", onLost); cleanups.push(() => canvas.removeEventListener("webglcontextlost", onLost));

  // ---- frame loop ---------------------------------------------------------------------------
  let last = performance.now(); let throttled = false; let maintainClock = 0; let lastWing = -1; let lastFocus = -2; let elapsed = 0; let warm = false;
  let lowPower = false; let prevS = 0; let walk = 0; let warpLevel = 0;
  // floor mirror slots: the shader mirrors 4 paintings. Slots are sticky: a painting keeps its slot while it
  // fades out (MIRROR_FADE_S), and a newcomer takes a slot only once one is free and fades in, so a reflection
  // never appears or vanishes at once. A painting reflects only once its texture is loaded (fading in too).
  const MIRROR_FADE_S = 0.6;
  const mirrorSlots: Array<{ index: number; w: number }> = [0, 1, 2, 3].map(() => ({ index: -1, w: 0 }));
  const nearestFour = () => layout.hangings.map((h, i) => [Math.abs(circ(h.s - sCur)), i] as const).sort((a, b) => a[0] - b[0]).slice(0, 4).map((e) => e[1]);
  const updateMirrorSlots = (dt: number) => {
    const wanted = nearestFour();
    const step = reducedMotion ? 1 : dt / MIRROR_FADE_S;
    mirrorSlots.forEach((slot) => {
      const p = slot.index >= 0 ? paintings[slot.index] : null;
      const target = p && wanted.includes(slot.index) && p.state === "loaded" && p.texture ? 1 : 0;
      slot.w = target > slot.w ? Math.min(target, slot.w + step) : Math.max(target, slot.w - step);
      if (slot.w === 0 && target === 0) slot.index = -1;
    });
    wanted.forEach((index) => {
      if (mirrorSlots.some((slot) => slot.index === index)) return;
      const free = mirrorSlots.find((slot) => slot.index < 0);
      if (free) { free.index = index; free.w = 0; }
    });
  };
  const ahead = new THREE.Vector3(); const paintPos = new THREE.Vector3(); const camPos = new THREE.Vector3();
  // The caption names the painting you can actually see: the closest one whose centre is on screen (camera from the
  // last frame). Nearest-along-the-path labelled a painting you had just drawn level with, already off screen.
  const labelPt = new THREE.Vector3();
  const visibleHanging = () => {
    let best = -1; let bd = Infinity;
    layout.hangings.forEach((h, i) => {
      const ds = circ(h.s - sCur); if (Math.abs(ds) > 9) return;
      const p = layout.wallPoint(sCur + ds, h.side, 0);
      labelPt.set(p.x, HANG_Y, p.z);
      const dist = labelPt.distanceTo(camera.position);
      labelPt.project(camera);
      if (labelPt.z < -1 || labelPt.z > 1 || Math.abs(labelPt.x) > 0.78 || Math.abs(labelPt.y) > 0.95) return;
      if (dist < bd) { bd = dist; best = i; }
    });
    return { index: best, dist: bd };
  };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (disposed || document.hidden || !warm) { last = now; return; }
    const rawDt = (now - last) / 1000;
    const dt = Math.min(0.05, rawDt); last = now; elapsed += dt;
    {
      // follow the target with an eased, speed-capped velocity: gentle scrolls feel the same as before, while a
      // hard swipe accelerates up to WALK_MAX_SPEED and decelerates into place instead of jumping
      const gap = sTarget - sCur;
      const wantVel = reducedMotion ? gap / Math.max(dt, 0.001) : clamp(gap * WALK_RESPONSE, -WALK_MAX_SPEED, WALK_MAX_SPEED);
      sVel = reducedMotion ? wantVel : sVel + (wantVel - sVel) * (1 - Math.exp(-dt * 9));
      let stepS = sVel * dt;
      if ((gap >= 0 && stepS > gap) || (gap <= 0 && stepS < gap)) { stepS = gap; sVel = 0; } // land on the target, never overshoot it (a reversal still eases through 0)
      sCur += stepS;
      if (Math.abs(sTarget - sCur) < 0.0005 && Math.abs(sVel) < 0.05) { sCur = sTarget; sVel = 0; }
    }
    // the hall is a loop: wrapping position (and everything tied to it) is invisible because the hall is duplicated past the seam
    for (let guard = 0; guard < 4 && (sCur >= LOOP || sCur < 0); guard += 1) {
      const dirW = sCur >= LOOP ? -1 : 1;
      sCur += dirW * LOOP; sTarget += dirW * LOOP; prevS += dirW * LOOP; wraps -= dirW;
      // the focus target lives in world space: move it into the same copy of the hall
      for (const v of [focusPos, focusLook, focusPosCur, focusLookCur]) { v.x += dirW * layout.shift.dx; v.z += dirW * layout.shift.dz; }
      focusK += dirW;
    }

    const ws = layout.wingState(sCur); const wing = ws.wing;
    const near = visibleHanging(); const focus = near.index >= 0 && near.dist < 6.5 ? near.index : -1;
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
    // floor mirror: the nearest paintings, crossfaded in and out (see updateMirrorSlots)
    floorMaterial.uniforms.uWalk.value = reducedMotion ? 0 : walk;
    floorMaterial.uniforms.uM.value = smoothstep(-skyUniforms.uSoft.value, skyUniforms.uSoft.value, (sCur - boundary) * dir); // wing palette crossfade at the visitor
    updateMirrorSlots(dt);
    mirrorSlots.forEach((slot, k) => {
      const pp = slot.index >= 0 ? paintings[slot.index] : null;
      const live = Boolean(pp && pp.state === "loaded" && pp.texture);
      if (pp) {
        // nearest copy of the hall, recomputed every frame, so the reflection follows the painting across the loop seam
        const wp = layout.wallPoint(copyNear(pp.hang.s, sCur), pp.hang.side, 0.07);
        mirror.uPC.value[k].set(wp.x, wp.z, wp.nx, wp.nz); mirror.uPS.value[k].set(pp.art.scale.x, pp.art.scale.y, 1);
      }
      mirror.uPHas.value[k] = live ? 2 : 0;
      mirror.uPW.value[k] = live ? slot.w : 0;
      (mirror[`uPT${k}` as "uPT0"] as { value: THREE.Texture | null }).value = live && pp ? pp.texture : null;
    });
    if (dustCount) updateDust(reducedMotion ? 0 : elapsed);
    if (!reducedMotion) labelMeshes.forEach((m, i) => { m.position.y = 3.05 + Math.sin(elapsed * 0.6 + i) * 0.04; });

    // adaptive quality (lib/render-budget.ts): fast frames step the render resolution up within the pixel budget;
    // slow frames drop filament octaves first, then resolution, then starlight
    const verdict = governor.sample(rawDt);
    if (verdict === "up" && governor.stepUp()) resize();
    else if (verdict === "down") {
      lowPower = true;
      if (skyUniforms.uFilOct.value > 3) skyUniforms.uFilOct.value -= 1;
      else if (governor.stepDown()) resize();
      else if (!throttled && dustCount) { throttled = true; dustGeometry.setDrawRange(0, Math.floor(dustCount * 0.35)); }
    }

    // camera: faces down the corridor and only follows the path's curve. The one exception is the
    // painting the visitor clicked: then it eases in to frame it, and eases back out when they walk on.
    const p0 = layout.pointAt(sCur); const p1 = layout.pointAt(sCur + 3.4);
    // sky: the warp's vanishing direction is down the corridor
    skyUniforms.uFwd.value.set(Math.sin(p0.h), 0, -Math.cos(p0.h));
    ahead.set(p1.x, CORRIDOR.eye, p1.z);
    camPos.set(p0.x, CORRIDOR.eye, p0.z);
    focusT = focusIndex >= 0 ? Math.min(1, focusT + dt / FOCUS_IN_S) : Math.max(0, focusT - dt / FOCUS_OUT_S);
    if (focusT > 0) {
      const glide = 1 - Math.exp(-dt * 4); // switching paintings mid-move: glide to the new target
      focusPosCur.lerp(focusPos, glide); focusLookCur.lerp(focusLook, glide);
      const e = focusT * focusT * focusT * (focusT * (focusT * 6 - 15) + 10); // smootherstep: no jolt at either end
      camPos.lerp(focusPosCur, e);
      ahead.lerp(focusLookCur, e);
    }
    camera.position.copy(camPos); backdrop.position.copy(camPos);
    // continuous travel for the cloud parallax: unwrap the loop (each period is a pure translation by layout.shift)
    skyUniforms.uDisp.value.set(camPos.x + wraps * layout.shift.dx, camPos.y, camPos.z + wraps * layout.shift.dz);
    wantDir.subVectors(ahead, camPos); if (wantDir.lengthSq() < 1e-6) wantDir.copy(lookDir); wantDir.normalize();
    if (!lookInit) { lookDir.copy(wantDir); lookInit = true; }
    else { lookDir.lerp(wantDir, 1 - Math.exp(-dt * (reducedMotion ? 20 : 7 + 0.6 * Math.abs(sVel)))); if (lookDir.lengthSq() < 1e-6) lookDir.copy(wantDir); lookDir.normalize(); }
    camera.lookAt(camPos.x + lookDir.x, camPos.y + lookDir.y, camPos.z + lookDir.z);
    // "View piece" anchor: just below the framed painting once the camera has arrived
    pieceClock += dt;
    if (focusIndex >= 0 && focusT > 0.92 && pieceClock > 0.05) {
      pieceClock = 0; const pp = paintings[focusIndex]; const wp = layout.wallPoint(pp.hang.s + focusK * LOOP, pp.hang.side, 0.07);
      const v = new THREE.Vector3(wp.x, HANG_Y - pp.art.scale.y / 2 - 0.12, wp.z).project(camera);
      onPiece({ x: ((v.x + 1) / 2) * root.clientWidth, y: ((1 - v.y) / 2) * root.clientHeight });
    }
    renderer.render(scene, camera);
  };

  // ---- warm-up: everything the first view needs happens behind the splash, then onReady --------------------
  // Shaders are compiled (in parallel where the browser supports it) and the nearest paintings ahead are
  // downloaded, decoded and uploaded before the first frame, so neither the compile stall nor texture pop-in
  // is visible. Capped at WARM_MAX_MS so a slow image can never keep the gallery closed.
  const WARM_MAX_MS = 8000;
  const WARM_PAINTINGS = 4;
  const nearestAhead = () => paintings.filter((p) => p.hasImage).sort((a, b) => aheadRank(a.hang.s) - aheadRank(b.hang.s)).slice(0, WARM_PAINTINGS);
  const warmUp = async () => {
    const startedAt = performance.now();
    const deadline = new Promise<void>((resolve) => window.setTimeout(resolve, WARM_MAX_MS));
    resize();
    const p0 = layout.pointAt(sCur); const p1 = layout.pointAt(sCur + 3.4);
    camera.position.set(p0.x, CORRIDOR.eye, p0.z); camera.lookAt(p1.x, CORRIDOR.eye, p1.z); camera.updateMatrixWorld();
    await Promise.race([Promise.all(labelsReady).then(() => undefined), deadline]); // signs are part of the scene to compile
    if (disposed) return;
    try { await Promise.race([renderer.compileAsync(scene, camera), deadline]); } catch { renderer.compile(scene, camera); }
    const first = nearestAhead();
    while (!disposed && performance.now() - startedAt < WARM_MAX_MS && first.some((p) => p.state !== "loaded" && p.state !== "failed")) {
      await new Promise((resolve) => window.setTimeout(resolve, 60));
    }
    if (disposed) return;
    warm = true; last = performance.now();
    frame(last); // first frame now, so the canvas has content when it fades in
    onReady();
  };
  maintain(0);
  void warmUp().catch((error) => { if (!disposed) onFail(error); });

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
