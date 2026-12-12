// Flow Gallery engine: a three.js corridor with bends, palette-driven flowing surfaces and
// static framed paintings. Framework-free; the React wrapper (flow-gallery.tsx) owns the UI.
import * as THREE from "three";
import { getArtworkTransformUrl } from "../../lib/catalogue";
import { blendPalettes, DEFAULT_PALETTE, extractSwatches, type RGB, type Swatch } from "../../lib/flow-gallery/palette";
import { CORRIDOR, type Hanging, type Layout } from "../../lib/flow-gallery/layout";
import { SURFACE_FRAGMENT, SURFACE_VERTEX } from "./shaders";

export type EngineState = { wing: number; focus: number };

export type EngineOptions = {
  canvas: HTMLCanvasElement;
  root: HTMLElement; // receives wheel / drag input
  layout: Layout;
  mobile: boolean;
  reducedMotion: boolean;
  onState: (state: EngineState) => void;
  onHover: (hover: { index: number; x: number; y: number } | null) => void;
  onOpen: (index: number) => void;
  onReady: () => void;
  onFail: (error: unknown) => void;
};

export type FlowGalleryController = {
  dispose: () => void;
  step: (dir: 1 | -1) => void;
  goToWing: (wing: number) => void;
  goToStart: () => void;
  goToEnd: () => void;
  setInteractive: (on: boolean) => void;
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
  material: THREE.MeshBasicMaterial;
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

function buildSurfaces(layout: Layout) {
  const hw = CORRIDOR.halfWidth; const H = CORRIDOR.height;
  const pos: number[] = []; const uvs: number[] = []; const aS: number[] = []; const aKind: number[] = []; const index: number[] = [];
  const vert = (x: number, y: number, z: number, u: number, v: number, s: number, kind: number) => { pos.push(x, y, z); uvs.push(u, v); aS.push(s); aKind.push(kind); return pos.length / 3 - 1; };
  let baseL = 0; let baseR = 0; let baseC = 0;
  let prev: number | null = null;
  const row = (s: number, uL: number, uR: number, uC: number) => {
    const p = layout.pointAt(s); const rx = Math.cos(p.h); const rz = Math.sin(p.h);
    const lx = p.x - rx * hw; const lz = p.z - rz * hw; const px = p.x + rx * hw; const pz = p.z + rz * hw;
    const b = pos.length / 3;
    vert(lx, 0, lz, uL, 0, s, 0); vert(lx, H, lz, uL, H, s, 0);
    vert(px, 0, pz, uR, 0, s, 0); vert(px, H, pz, uR, H, s, 0);
    vert(lx, 0, lz, uC, -hw, s, 2); vert(px, 0, pz, uC, hw, s, 2);
    vert(lx, H, lz, uC, -hw, s, 1); vert(px, H, pz, uC, hw, s, 1);
    if (prev !== null) {
      for (const [a, c] of [[0, 1], [2, 3], [4, 5], [6, 7]]) index.push(prev + a, prev + c, b + c, prev + a, b + c, b + a);
    }
    prev = b;
  };
  layout.pieces.forEach((piece, pi) => {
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
  const cap = (s: number) => {
    const p = layout.pointAt(s); const rx = Math.cos(p.h); const rz = Math.sin(p.h);
    const b = pos.length / 3;
    vert(p.x - rx * hw, 0, p.z - rz * hw, -hw + 60, 0, s, 0); vert(p.x + rx * hw, 0, p.z + rz * hw, hw + 60, 0, s, 0);
    vert(p.x + rx * hw, H, p.z + rz * hw, hw + 60, H, s, 0); vert(p.x - rx * hw, H, p.z - rz * hw, -hw + 60, H, s, 0);
    index.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  cap(0); cap(layout.length);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("aS", new THREE.Float32BufferAttribute(aS, 1));
  geometry.setAttribute("aKind", new THREE.Float32BufferAttribute(aKind, 1));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}

function makeHaloTexture() {
  const size = 128; const c = document.createElement("canvas"); c.width = c.height = size;
  const ctx = c.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, "rgba(255,236,196,0.85)"); g.addColorStop(0.45, "rgba(255,222,170,0.32)"); g.addColorStop(1, "rgba(255,210,150,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(c); texture.colorSpace = THREE.SRGBColorSpace; return texture;
}

async function makeLabelTexture(kicker: string, title: string) {
  try { await Promise.race([Promise.all([document.fonts.load('400 80px "Cormorant Garamond"'), document.fonts.load('400 26px "Jost"')]), new Promise((r) => setTimeout(r, 1500))]); } catch { /* fall back to system fonts */ }
  const c = document.createElement("canvas"); c.width = 1024; c.height = 256;
  const ctx = c.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(512, 128, 10, 512, 128, 470);
    g.addColorStop(0, "rgba(20,16,12,0.5)"); g.addColorStop(1, "rgba(20,16,12,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, 1024, 256);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    (ctx as unknown as { letterSpacing?: string }).letterSpacing = "9px";
    ctx.fillStyle = "rgba(231,206,150,0.95)"; ctx.font = '400 26px "Jost", system-ui, sans-serif';
    ctx.fillText(kicker.toUpperCase(), 512, 70);
    (ctx as unknown as { letterSpacing?: string }).letterSpacing = "1px";
    let size = 92; ctx.font = `400 ${size}px "Cormorant Garamond", Georgia, serif`;
    while (ctx.measureText(title).width > 900 && size > 36) { size -= 4; ctx.font = `400 ${size}px "Cormorant Garamond", Georgia, serif`; }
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
  const { canvas, root, layout, mobile, reducedMotion, onState, onHover, onOpen, onReady, onFail } = options;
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

  // ---- corridor surfaces -------------------------------------------------------------------
  const surfaceGeometry = buildSurfaces(layout); disposables.push(surfaceGeometry);
  const surfaceMaterial = new THREE.ShaderMaterial({
    vertexShader: SURFACE_VERTEX, fragmentShader: SURFACE_FRAGMENT, side: THREE.DoubleSide,
    defines: { OCT: mobile ? 3 : 4 },
    uniforms: {
      uTime: { value: 0 }, uFlow: { value: reducedMotion ? 0 : 1 }, uHalf: { value: hw }, uHeight: { value: CORRIDOR.height },
      uSB: { value: 0 }, uDir: { value: 1 }, uSoft: { value: 3.4 },
      uA: { value: shown[0] }, uB: { value: shown[Math.min(1, shown.length - 1)] },
      uFog: { value: new THREE.Vector3(((FOG_HEX >> 16) & 255) / 255, ((FOG_HEX >> 8) & 255) / 255, (FOG_HEX & 255) / 255) },
      uFogRange: { value: new THREE.Vector2(7, 30) },
    },
  });
  disposables.push(surfaceMaterial);
  const surfaces = new THREE.Mesh(surfaceGeometry, surfaceMaterial); surfaces.frustumCulled = false; scene.add(surfaces);

  // ---- paintings ---------------------------------------------------------------------------
  const planeGeo = new THREE.PlaneGeometry(1, 1); const boxGeo = new THREE.BoxGeometry(1, 1, 1); disposables.push(planeGeo, boxGeo);
  const haloTexture = makeHaloTexture(); disposables.push(haloTexture);
  const frameMaterial = new THREE.MeshBasicMaterial({ color: 0x2b2118 }); disposables.push(frameMaterial);
  const paintings: Painting[] = layout.hangings.map((hang) => {
    const material = new THREE.MeshBasicMaterial({ color: 0x3a342c }); disposables.push(material);
    const haloMaterial = new THREE.MeshBasicMaterial({ map: haloTexture, color: 0xffe2b0, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }); disposables.push(haloMaterial);
    const art = new THREE.Mesh(planeGeo, material);
    const frame = new THREE.Mesh(boxGeo, frameMaterial);
    const halo = new THREE.Mesh(planeGeo, haloMaterial);
    const wall = (inset: number) => layout.wallPoint(hang.s, hang.side, inset);
    const place = (mesh: THREE.Mesh, inset: number) => { const p = wall(inset); mesh.position.set(p.x, HANG_Y, p.z); mesh.rotation.y = Math.atan2(p.nx, p.nz); };
    place(art, 0.074); place(frame, 0.036); place(halo, 0.012);
    scene.add(halo, frame, art);
    const w = hang.work;
    const aspect = w.width && w.height ? clamp(w.width / w.height, 0.4, 2.6) : 0.8;
    const cm = lengthInCm(w);
    const painting: Painting = { hang, aspect, baseHeight: cm ? clamp(0.88 + cm / 400, 0.9, 1.1) * 1.45 : 1.45, frame, art, halo, material, texture: null, state: "idle", fade: 0, hover: 0, hasImage: Boolean(w.images[0]?.storage_path) };
    fit(painting);
    if (!painting.hasImage) painting.state = "failed";
    return painting;
  });
  function fit(p: Painting) {
    let h = p.baseHeight; let w = h * p.aspect; if (w > 2.1) { w = 2.1; h = w / p.aspect; }
    p.art.scale.set(w, h, 1); p.frame.scale.set(w + 0.12, h + 0.12, 0.07); p.halo.scale.set(w * 2.1 + 0.9, h * 2.1 + 0.9, 1);
  }

  // ---- hanging signs -----------------------------------------------------------------------
  const labelMeshes: THREE.Mesh[] = [];
  layout.wings.forEach((wing) => {
    void makeLabelTexture(wing.index === 0 ? "Welcome · Chroma Fairy" : "Entering", wing.name).then((texture) => {
      if (disposed) { texture.dispose(); return; }
      disposables.push(texture);
      const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }); disposables.push(material);
      const mesh = new THREE.Mesh(planeGeo, material); mesh.scale.set(4.2, 1.05, 1);
      const p = layout.pointAt(wing.signS); mesh.position.set(p.x, 3.05, p.z); mesh.rotation.y = -p.h;
      scene.add(mesh); labelMeshes.push(mesh);
    });
  });

  // ---- fairy dust ---------------------------------------------------------------------------
  const DUST_WINDOW = 34;
  const dustCount = reducedMotion ? 0 : mobile ? 90 : 220;
  const dustPos = new Float32Array(dustCount * 3);
  const dustSeeds = Array.from({ length: dustCount }, () => ({ s: Math.random() * DUST_WINDOW, lat: (Math.random() * 2 - 1) * (hw - 0.3), y: 0.3 + Math.random() * (CORRIDOR.height - 0.7), spd: 0.2 + Math.random() * 0.35, ph: Math.random() * 6.28, amp: 0.08 + Math.random() * 0.22 }));
  const dustGeometry = new THREE.BufferGeometry(); dustGeometry.setAttribute("position", new THREE.BufferAttribute(dustPos, 3)); dustGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const dustMaterial = new THREE.PointsMaterial({ map: haloTexture, color: 0xffe6b8, size: mobile ? 0.085 : 0.07, sizeAttenuation: true, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  disposables.push(dustGeometry, dustMaterial);
  const dust = new THREE.Points(dustGeometry, dustMaterial); dust.frustumCulled = false; if (dustCount) scene.add(dust);
  const updateDust = (time: number) => {
    const base = sCur - 6;
    for (let i = 0; i < dustCount; i += 1) {
      const d = dustSeeds[i];
      const along = d.s + time * d.spd * 0.6;
      const s = base + (((along - base) % DUST_WINDOW) + DUST_WINDOW) % DUST_WINDOW;
      const p = layout.pointAt(s); const rx = Math.cos(p.h); const rz = Math.sin(p.h);
      const lat = d.lat + Math.sin(time * 0.37 + d.ph) * d.amp;
      dustPos[i * 3] = p.x + rx * lat; dustPos[i * 3 + 1] = d.y + Math.sin(time * 0.5 + d.ph) * d.amp * 0.6; dustPos[i * 3 + 2] = p.z + rz * lat;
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
      const texture = new THREE.Texture(source as HTMLImageElement); texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy()); texture.needsUpdate = true;
      p.texture = texture; p.material.map = texture; p.material.color.setScalar(0); p.material.needsUpdate = true; p.fade = 0;
      p.aspect = img.naturalWidth / Math.max(1, img.naturalHeight); fit(p);
      p.state = "loaded";
    } catch { p.state = "failed"; } finally { inflight -= 1; pump(); }
  };
  const pump = () => {
    while (!disposed && inflight < 3 && queue.length) {
      queue.sort((a, b) => Math.abs(a.hang.s - sCur) - Math.abs(b.hang.s - sCur));
      const next = queue.shift(); if (next && next.state === "queued") void startLoad(next);
    }
  };
  const releaseTexture = (p: Painting) => {
    p.texture?.dispose(); p.texture = null; p.material.map = null; p.material.color.setHex(0x3a342c); p.material.needsUpdate = true; p.state = "idle"; p.fade = 0;
  };
  const maintain = (wing: number) => {
    paintings.forEach((p) => {
      const d = Math.abs(p.hang.wing - wing);
      if (d <= 1) { if (p.state === "idle" && p.hasImage) { p.state = "queued"; queue.push(p); } }
      else if (d >= 3 && p.state === "loaded") releaseTexture(p);
    });
    pump();
  };

  // ---- navigation ---------------------------------------------------------------------------
  let sCur = 0; let sTarget = 0; let interactive = true; let lastInput = performance.now(); let snapped = true;
  const lookCur = new THREE.Vector3(); let lookInit = false;
  const stops = layout.hangings.map((h) => h.s);
  const touchInput = () => { lastInput = performance.now(); snapped = false; };
  const step = (dir: 1 | -1) => {
    touchInput();
    if (dir > 0) { const next = stops.find((s) => s > sTarget + 0.35); sTarget = next ?? layout.length - 1.5; }
    else { const before = [...stops].reverse().find((s) => s < sTarget - 0.35); sTarget = before ?? 0; }
    snapped = true;
  };
  const nudge = (ds: number) => { touchInput(); sTarget = clamp(clamp(sTarget + ds, 0, layout.length - 0.5), sCur - 14, sCur + 14); };
  const onWheel = (event: WheelEvent) => {
    if (!interactive || (event.target as HTMLElement | null)?.closest("[data-cf-overlay]")) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 24 : event.deltaMode === 2 ? 400 : 1;
    const delta = clamp((Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX) * unit, -160, 160);
    nudge(delta * 0.011);
  };

  const arts = paintings.map((p) => p.art);
  const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2();
  // The first thing under the pointer; paintings only count when nothing (a wall around a bend) is in front.
  const pick = (cx: number, cy: number) => {
    const rect = root.getBoundingClientRect(); if (!rect.width || !rect.height) return -1;
    ndc.set(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
    camera.updateMatrixWorld(); ray.setFromCamera(ndc, camera); ray.far = 14;
    const hit = ray.intersectObjects([surfaces, ...arts], false)[0];
    return hit ? arts.indexOf(hit.object as THREE.Mesh) : -1;
  };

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
    if (!drag.moved) { drag.moved = true; setHover(-1, 0, 0); }
    const now = performance.now(); const ds = -(Math.abs(dy) > Math.abs(dx) ? dy : dx) * 0.016;
    drag.v = drag.v * 0.6 + (ds / Math.max(0.008, (now - drag.t) / 1000)) * 0.4; drag.t = now;
    nudge(ds);
  };
  const onUp = (event: PointerEvent) => {
    if (!drag || drag.id !== event.pointerId) return;
    const finished = drag; drag = null;
    if (!interactive) return;
    if (!finished.moved) { const index = pick(event.clientX, event.clientY); if (index >= 0) onOpen(index); return; }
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
  };
  const observer = new ResizeObserver(resize); observer.observe(root); cleanups.push(() => observer.disconnect()); resize();
  const onLost = (event: Event) => { event.preventDefault(); onFail(new Error("WebGL context lost")); };
  canvas.addEventListener("webglcontextlost", onLost); cleanups.push(() => canvas.removeEventListener("webglcontextlost", onLost));

  // ---- frame loop ---------------------------------------------------------------------------
  let last = performance.now(); let ratio = Math.min(window.devicePixelRatio || 1, maxRatio); let frames = 0; let frameTime = 0; let throttled = false; let maintainClock = 0; let lastWing = -1; let lastFocus = -2; let reported = false; let elapsed = 0;
  const ahead = new THREE.Vector3(); const paintPos = new THREE.Vector3(); const camPos = new THREE.Vector3();
  const nearestHanging = () => { let best = -1; let bd = Infinity; layout.hangings.forEach((h, i) => { const d = Math.abs(h.s - sCur); if (d < bd) { bd = d; best = i; } }); return { index: best, dist: bd }; };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (disposed || document.hidden) { last = now; return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now; elapsed += dt;
    // idle: settle gently on the nearest painting
    if (!snapped && interactive && !drag && now - lastInput > 900) {
      snapped = true; let best = -1; let bd = Infinity; stops.forEach((st) => { const d = Math.abs(st - sTarget); if (d < bd) { bd = d; best = st; } });
      if (best >= 0 && bd < 1.6) sTarget = best;
    }
    sCur += (sTarget - sCur) * (1 - Math.exp(-dt * (reducedMotion ? 16 : 4.2)));
    if (Math.abs(sTarget - sCur) < 0.0005) sCur = sTarget;

    const wing = layout.wingAt(sCur);
    const near = nearestHanging(); const focus = near.index >= 0 && near.dist < 1.7 ? near.index : -1;
    if (wing !== lastWing || focus !== lastFocus) { lastWing = wing; lastFocus = focus; onState({ wing, focus }); }
    maintainClock += dt; if (maintainClock > 0.3) { maintainClock = 0; maintain(wing); }

    // palettes: current wing (A) and the neighbour on the nearer side of the junction (B)
    const w = layout.wings[wing]; const mid = (w.sStart + w.sEnd) / 2;
    const nb = sCur >= mid ? Math.min(layout.wings.length - 1, wing + 1) : Math.max(0, wing - 1);
    const dir = nb > wing ? 1 : -1;
    const boundary = nb === wing ? w.sEnd : dir > 0 ? w.sEnd : w.sStart;
    const rate = 1 - Math.exp(-dt * 1.4);
    [wing, nb].forEach((i) => shown[i].forEach((v, c) => v.lerp(new THREE.Vector3(...target[i][c]), rate)));
    const u = surfaceMaterial.uniforms;
    u.uA.value = shown[wing]; u.uB.value = shown[nb]; u.uSB.value = boundary; u.uDir.value = dir; u.uTime.value = elapsed;

    // paintings: fade in once loaded, soft shimmer on hover; halos brighten as you approach
    paintings.forEach((p, i) => {
      p.hover += ((i === hoverIndex ? 1 : 0) - p.hover) * (1 - Math.exp(-dt * 7));
      if (p.state === "loaded") { if (p.fade < 1) p.fade = Math.min(1, p.fade + dt * 1.4); p.material.color.setScalar(p.fade * (1 + 0.07 * p.hover)); }
      const prox = 1 - smoothstep(1.2, 6.5, Math.abs(sCur - p.hang.s));
      const shimmer = reducedMotion ? 0 : 0.035 * Math.sin(elapsed * 1.3 + i * 1.7) + 0.12 * p.hover * (0.6 + 0.4 * Math.sin(elapsed * 5 + i));
      (p.halo.material as THREE.MeshBasicMaterial).opacity = clamp(0.26 + 0.5 * prox + 0.2 * p.hover + shimmer, 0, 1);
    });
    if (dustCount) updateDust(reducedMotion ? 0 : elapsed);
    if (!reducedMotion) labelMeshes.forEach((m, i) => { m.position.y = 3.05 + Math.sin(elapsed * 0.6 + i) * 0.04; });

    // adaptive quality: if the device cannot hold ~35fps, trade resolution first, then dust
    frames += 1; frameTime += dt;
    if (frames >= 90) {
      const avg = frameTime / frames; frames = 0; frameTime = 0;
      if (elapsed > 4 && avg > 0.029) {
        if (ratio > 0.75) { ratio = Math.max(0.75, ratio * 0.85); renderer.setPixelRatio(ratio); resize(); }
        else if (!throttled && dustCount) { throttled = true; dustGeometry.setDrawRange(0, Math.floor(dustCount * 0.35)); }
      }
    }

    // camera: follow the path, turn toward the painting being passed
    const p0 = layout.pointAt(sCur); const p1 = layout.pointAt(sCur + 3.4);
    ahead.set(p1.x, CORRIDOR.eye, p1.z);
    let weight = 0;
    if (near.index >= 0) {
      const h = layout.hangings[near.index]; const wp = layout.wallPoint(h.s, h.side, 0);
      weight = 1 - smoothstep(0.5, 2.8, near.dist);
      paintPos.set(wp.x, HANG_Y, wp.z);
      ahead.lerp(paintPos, weight * 0.88);
      const rx = Math.cos(p0.h); const rz = Math.sin(p0.h);
      camPos.set(p0.x - h.side * rx * weight * 0.38, CORRIDOR.eye, p0.z - h.side * rz * weight * 0.38);
    } else camPos.set(p0.x, CORRIDOR.eye, p0.z);
    camera.position.copy(camPos);
    if (mouse.on && !reducedMotion && interactive) { const rx = Math.cos(p0.h); const rz = Math.sin(p0.h); ahead.x += rx * mouse.x * 0.55; ahead.z += rz * mouse.x * 0.55; ahead.y -= mouse.y * 0.2; }
    if (!lookInit) { lookCur.copy(ahead); lookInit = true; } else lookCur.lerp(ahead, 1 - Math.exp(-dt * (reducedMotion ? 20 : 6)));
    camera.lookAt(lookCur);
    renderer.render(scene, camera);
    if (!reported) { reported = true; onReady(); }
  };
  maintain(0);
  raf = requestAnimationFrame(frame);

  return {
    step,
    goToWing: (i) => { touchInput(); const wing = layout.wings[clamp(i, 0, layout.wings.length - 1)]; sTarget = wing.firstStop - 1.2; snapped = true; },
    goToStart: () => { touchInput(); sTarget = 0; snapped = true; },
    goToEnd: () => { touchInput(); sTarget = layout.length - 1.5; snapped = true; },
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
