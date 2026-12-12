// Shaders for the Flow Gallery: cosmos walls/ceiling, water floor, live paintings, starlight.
// All custom shaders write raw sRGB values (no three colour-space conversion), so the screen and the
// planar reflection render target agree.

const NOISE = /* glsl */ `
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0; float a = 0.5;
  for (int i = 0; i < OCT; i++) { v += a * noise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return v;
}
`;


// ---- shared band field: walls, ceiling and the floor's procedural mirror all call wallColor() -----
// Broad, layered ring-band ribbons made of fine parallel striations (crisp edges, white-hot cores, hue
// shifting across each band), over a near-black base, with a faint watercolour bleed and paper grain.
const BANDS = /* glsl */ `
uniform float uTime;
uniform float uFlow;
uniform float uSB;
uniform float uDir;
uniform float uSoft;
uniform float uStars;
uniform float uStreak;
uniform float uStreakSpeed;
uniform float uPhase;
uniform float uWarp;
uniform float uBandN;
uniform float uBandWidth;
uniform float uStri;
uniform float uGrain;
uniform vec3 uA[5];
uniform vec3 uB[5];
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec3 palette(float k, float m) {
  vec3 c = mix(mix(uA[0], uB[0], m), mix(uA[1], uB[1], m), smoothstep(0.0, 0.25, k));
  c = mix(c, mix(uA[2], uB[2], m), smoothstep(0.25, 0.5, k));
  c = mix(c, mix(uA[3], uB[3], m), smoothstep(0.5, 0.75, k));
  return mix(c, mix(uA[4], uB[4], m), smoothstep(0.75, 1.0, k));
}
float starLayer(vec2 p, float scale, float t, float density) {
  vec2 g = p * scale; vec2 id = floor(g); vec2 f = fract(g) - 0.5;
  float h = hash(id);
  if (h < 1.0 - density) return 0.0;
  vec2 off = (vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5) * 0.6;
  float size = 0.02 + 0.04 * hash(id + 11.3);
  return smoothstep(size, 0.0, length(f - off)) * (0.6 + 0.4 * sin(t * (0.8 + 2.4 * hash(id + 5.0)) + h * 80.0));
}
// u runs along the corridor, v across the surface (0..span)
vec3 wallColor(float u, float v, float span, float seed, float m, float t) {
  vec3 acc = vec3(0.0);
  float uu = (u - uPhase) / (1.0 + uWarp * 1.8);               // walking stretches the bands toward the vanishing point
  for (int i = 0; i < 4; i++) {
    if (float(i) >= uBandN) break;
    float fi = float(i);
    float id = fi + seed * 4.0;
    float centre = ((fi + 0.5) / uBandN) * span + sin(uu * (0.15 + 0.05 * fi) + id * 2.1) * 0.17 * span + sin(uu * 0.06 + id * 5.0) * 0.1 * span;
    float hwid = span * (0.075 + 0.035 * sin(uu * 0.09 + id * 3.3)) * uBandWidth;
    float bleed = (noise(vec2(uu * 0.5 + id * 7.0, v * 0.9)) - 0.5) * 0.35 * uGrain * hwid;   // watercolour edge bleed
    float dd = (v - centre + bleed) / hwid;
    float ad = abs(dd);
    float inside = 1.0 - smoothstep(0.93, 1.0, ad);          // crisp edge
    float stri = 0.5 + 0.5 * sin(dd * 38.0 + noise(vec2(uu * 0.35, dd * 4.0 + id)) * 7.0);
    stri = mix(1.0, 0.3 + 0.7 * stri * stri, uStri);          // fine parallel striations
    float core = exp(-dd * dd * 3.0);
    float k = 0.5 + 0.5 * sin(dd * 1.7 + uu * 0.09 + id * 2.3 + t * 0.03);
    vec3 pc = palette(k, m) * 1.8 + 0.04;
    vec3 prism = 0.5 + 0.5 * cos(6.28318 * (k * 0.7 + id * 0.21 + uu * 0.008 + vec3(0.0, 0.33, 0.67)));
    vec3 col = mix(pc, prism, 0.38);
    col = mix(col, vec3(1.0, 0.96, 0.9), core * core * 0.7);   // white-hot core
    col += col * smoothstep(0.7, 1.0, ad) * inside * 0.45;      // luminous rim
    float pool = 0.8 + 0.4 * noise(vec2(uu * 0.8 + id, v * 2.2));
    acc += col * inside * stri * (0.5 + 0.7 * core) * mix(1.0, pool, uGrain);
    acc += col * exp(-max(ad - 1.0, 0.0) * 4.0) * (1.0 - inside) * 0.1;   // soft glow just outside the edge
  }
  // warp response: fine streaks along the corridor that stretch toward the vanishing point while walking
  float ws = pow(noise(vec2((u - uPhase * 2.5) * 0.1, v * 46.0)), 5.0) * uWarp * 2.4;
  acc += ws * mix(palette(0.8, m) * 1.6, vec3(1.0), 0.35);
  acc *= uStreak;
  // sparse pinpoint stars
  vec2 sp = vec2(u, v) + seed * 31.0;
  acc += (starLayer(sp, 2.0, t, uStars) + 0.5 * starLayer(sp + 9.0, 5.0, t * 1.3, uStars * 1.3)) * vec3(1.0, 0.95, 0.88) * 0.55;
  // paper grain
  acc *= 1.0 + (hash(vec2(u, v) * vec2(53.0, 61.0)) - 0.5) * 0.3 * uGrain;
  return 1.0 - exp(-acc * 1.15);                             // soft shoulder so overlaps never blow out
}
`;

// ---- walls + ceiling ------------------------------------------------------------------------------
export const SURFACE_VERTEX = /* glsl */ `
attribute float aS;
attribute float aKind;
varying vec3 vWorld;
varying vec2 vP;
varying float vS;
varying float vKind;
varying float vView;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz; vP = uv; vS = aS; vKind = aKind;
  vec4 mv = viewMatrix * wp;
  vView = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

export const SURFACE_FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vWorld;
varying vec2 vP;
varying float vS;
varying float vKind;
varying float vView;
uniform float uHalf;
uniform float uHeight;
uniform vec3 uFog;
uniform vec2 uFogRange;
${BANDS}
void main() {
  float m = smoothstep(-uSoft, uSoft, (vS - uSB) * uDir);
  float t = uTime * uFlow * uStreakSpeed;
  vec3 col;
  if (vKind > 0.5) {
    col = wallColor(vS, vP.y + uHalf, uHalf * 2.0, 1.0, m, t) * 0.85;
  } else {
    col = wallColor(vS, vWorld.y, uHeight, 0.0, m, t);
    col *= mix(0.65, 1.0, smoothstep(0.0, 0.7, vWorld.y));
  }
  col += palette(0.0, m) * 0.05;                              // faint palette tint in the dark gaps
  col = mix(col, uFog, smoothstep(uFogRange.x, uFogRange.y, vView));
  gl_FragColor = vec4(col, 1.0);
}
`;

// ---- floor: black water with a procedural mirror -------------------------------------------------
// The mesh is rotated -90deg about X, so local xy = (world x, -world z). aD is the lateral offset (+ right),
// aRight the path's right vector, aS the centreline arclength.
export const WATER_VERTEX = /* glsl */ `
attribute float aS;
attribute float aD;
attribute vec2 aRight;
varying vec2 vW;
varying vec3 vWorld;
varying float vView;
varying float vS;
varying float vD;
varying vec2 vRight;
void main() {
  vW = position.xy; vS = aS; vD = aD; vRight = aRight;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vec4 mv = viewMatrix * wp;
  vView = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const mirrorPaintings = [0, 1, 2, 3].map((i) => /* glsl */ `
  {
    vec2 rel = hitW.xz - uPC[${i}].xy;
    vec2 q = vec2(dot(rel, vec2(uPC[${i}].w, -uPC[${i}].z)) / uPS[${i}].x, (hitW.y - 1.6) / uPS[${i}].y);
    vec3 tx = texture2D(uPT${i}, clamp(q + 0.5, 0.0, 1.0)).rgb; // sampled outside the branch so mip derivatives stay valid
    float nd = abs(dot(rel, uPC[${i}].zw));
    if (!ceilHit && uPHas[${i}] > 0.5 && nd < 0.7 && abs(q.x) < 0.53 && abs(q.y) < 0.53) {
      bool inArt = abs(q.x) < 0.5 && abs(q.y) < 0.5;
      vec3 pc = inArt ? (uPHas[${i}] > 1.5 ? tx : uGlowCol[${i}] * 0.7) : vec3(0.1, 0.08, 0.06);
      mirror = mix(mirror, pc, 0.92);
    }
  }`).join("\n");

export const WATER_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vW;
varying vec3 vWorld;
varying float vView;
varying float vS;
varying float vD;
varying vec2 vRight;
uniform float uHalf;
uniform float uHeight;
uniform float uRipple;
uniform float uReflect;
uniform float uDark;
uniform float uWalk;
uniform float uWaterT;
uniform float uAgit;
uniform float uAgitScale;
uniform vec2 uViewer;
uniform vec3 uFog;
uniform vec2 uFogRange;
uniform vec4 uPC[4];
uniform vec3 uPS[4];
uniform float uPHas[4];
uniform vec3 uGlowCol[4];
uniform sampler2D uPT0;
uniform sampler2D uPT1;
uniform sampler2D uPT2;
uniform sampler2D uPT3;
${BANDS}
// surface slope: slow swells on a gently warped surface, finer ripples, rings from the viewer;
// movement (uAgit) adds choppier ripples that settle back after a moment
vec2 slope(vec2 p0, float t) {
  vec2 p = p0 + 0.3 * vec2(noise(p0 * 0.6 + t * 0.07), noise(p0 * 0.6 + 5.0 - t * 0.06)) + vec2(t * 0.05, t * 0.02);
  vec2 g = vec2(0.0);
  vec2 k1 = vec2(1.7, 0.9) * 1.1; g += k1 * 0.45 * cos(dot(k1, p) + t * 0.55);
  vec2 k2 = vec2(-0.8, 1.9) * 1.2; g += k2 * 0.38 * cos(dot(k2, p) - t * 0.45 + 1.3);
  vec2 k3 = vec2(3.1, -2.2); g += k3 * 0.2 * cos(dot(k3, p) + t * 0.9 + 2.1);
  vec2 k4 = vec2(-4.3, -3.4); g += k4 * 0.12 * cos(dot(k4, p) - t * 0.8 + 4.2);
  vec2 k5 = vec2(5.6, 2.9); g += k5 * 0.1 * uAgit * uAgitScale * cos(dot(k5, p) + t * 2.1);
  vec2 k6 = vec2(-2.4, 6.1); g += k6 * 0.09 * uAgit * uAgitScale * cos(dot(k6, p) - t * 1.9 + 0.7);
  vec2 d = p0 - uViewer; float r = length(d) + 0.001;
  g += (d / r) * (cos(r * 7.5 - t * 2.4) * 0.9 + cos(r * 4.0 - t * 1.6) * 0.5) * exp(-r * 0.5) * (uWalk + 0.5 * uAgit) * uAgitScale * 1.5;
  return g * 0.5;
}
void main() {
  float m = smoothstep(-uSoft, uSoft, (vS - uSB) * uDir);
  float tt = uTime * uFlow * uStreakSpeed;
  vec2 g = slope(vW, uWaterT) * uRipple;
  // near-clean mirror at rest; walking stirs it (uAgit) and it settles back
  float k = 0.05 * (0.35 + 1.7 * uAgit);
  vec3 N = normalize(vec3(-g.x * k * 4.0, 1.0, g.y * k * 4.0));
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 R = reflect(-V, N);
  R.y = max(R.y, 0.04); R = normalize(R);
  vec2 right = vRight; vec2 fwd = vec2(right.y, -right.x);
  float rl = dot(R.xz, right); float rf = dot(R.xz, fwd);
  float side = rl >= 0.0 ? 1.0 : -1.0;
  float tw = (side * uHalf - vD) / (abs(rl) > 0.001 ? rl : 0.001 * side);
  float tc = uHeight / R.y;
  bool ceilHit = tc < tw;
  float tH = max(0.0, min(tw, tc));
  float uHit = vS + rf * tH;
  vec3 mirror;
  if (ceilHit) mirror = wallColor(uHit, vD + rl * tH + uHalf, uHalf * 2.0, 1.0, m, tt) * 0.85;
  else mirror = wallColor(uHit, R.y * tH, uHeight, 0.0, m, tt) * mix(0.65, 1.0, smoothstep(0.0, 0.7, R.y * tH));
  vec3 hitW = vWorld + R * tH;
${mirrorPaintings}
  float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 2.0);
  float refl = uReflect * (0.55 + 0.45 * fres) * exp(-tH * 0.1);
  vec3 col = palette(0.0, m) * (1.0 - uDark) * 0.2 + mirror * refl;
  col += vec3(1.0, 0.92, 0.78) * smoothstep(0.12, 0.45, length(g)) * 0.04 * (0.4 + fres); // glints on ripple crests
  col = mix(col, uFog, smoothstep(uFogRange.x, uFogRange.y, vView));
  gl_FragColor = vec4(col, 1.0);
}
`;

// ---- paintings: gentle live flow, adapted from the omma-v3 painting-flow technique ---------
export const PAINTING_VERTEX = /* glsl */ `
varying vec2 vUv;
varying float vView;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

export const PAINTING_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying float vView;
uniform sampler2D uTex;
uniform vec2 uTexRes;
uniform float uTime;
uniform float uAmp;
uniform float uFade;
uniform float uBright;
uniform float uHas;
uniform vec3 uBase;
uniform vec3 uFog;
uniform vec2 uFogRange;
${NOISE}
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 sp(vec2 uv) { return texture2D(uTex, clamp(uv, 0.002, 0.998)).rgb; }
void main() {
  vec3 col = uBase;
  if (uHas > 0.5) {
    if (uAmp < 0.002) {
      col = texture2D(uTex, vUv).rgb;
    } else {
      vec2 base = vUv;
      float t = uTime * 0.05 * uAmp;
      vec2 warp = (vec2(fbm(base * 3.0 + t), fbm(base * 3.0 + vec2(4.7, 2.1) - t)) - 0.5) * 0.012 * uAmp;
      vec2 uv = base + warp;
      float e = 1.5 / max(uTexRes.x, uTexRes.y);
      float gx = lum(sp(uv + vec2(e, 0.0))) - lum(sp(uv - vec2(e, 0.0)));
      float gy = lum(sp(uv + vec2(0.0, e))) - lum(sp(uv - vec2(0.0, e)));
      vec2 flow = vec2(-gy, gx);
      float fl = length(flow);
      flow = fl > 1e-4 ? flow / fl : vec2(0.0);
      vec2 drift = vec2(fbm(base * 2.0 - t * 0.5), fbm(base * 2.0 + vec2(9.1, 3.3) + t * 0.5)) - 0.5;
      flow = normalize(flow + drift * 0.8 + 1e-5);
      float tt = uTime * 0.09 * uAmp;
      float scale = 0.02;
      col = mix(sp(uv - flow * fract(tt) * scale), sp(uv - flow * fract(tt + 0.5) * scale), abs(1.0 - 2.0 * fract(tt)));
    }
  }
  col *= uFade * uBright;
  col = mix(col, uFog, smoothstep(uFogRange.x, uFogRange.y, vView));
  gl_FragColor = vec4(col, 1.0);
}
`;

// ---- starlight (firefly-like dust) ---------------------------------------------------------
export const DUST_VERTEX = /* glsl */ `
attribute float aPhase;
uniform float uTime;
uniform float uSize;
uniform float uScale;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float rate = 0.35 + fract(aPhase * 7.13) * 0.9;
  float s = sin(uTime * rate + aPhase * 40.0);
  float glow = 0.45 + 0.35 * s;
  float flash = pow(max(0.0, sin(uTime * rate * 0.5 + aPhase * 91.0)), 24.0); // occasional twinkle
  float a = clamp(glow + flash * 0.9, 0.0, 1.0);
  float dist = -mv.z;
  vAlpha = a * (1.0 - smoothstep(10.0, 27.0, dist)) * smoothstep(0.4, 1.6, dist);
  gl_PointSize = uSize * (uScale / max(0.1, dist)) * (0.75 + 0.5 * a + flash);
  gl_Position = projectionMatrix * mv;
}
`;

export const DUST_FRAGMENT = /* glsl */ `
precision highp float;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = pow(max(0.0, 1.0 - d), 2.0) * vAlpha;
  gl_FragColor = vec4(vec3(1.0, 0.84, 0.52) * a, a);
}
`;
