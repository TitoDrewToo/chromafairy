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


const STREAK = /* glsl */ `
// Luminous prismatic ribbons / light-trails (oil-on-water, aurora, hyperspace). p.x runs along the flow;
// phase drifts the ribbons along it. Hue comes from the wing palette plus a slow spectrum drift.
vec3 ribbons(vec2 p, float phase, float t, vec3 pal) {
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec2 q = vec2(p.x * (0.7 + fi * 0.35) - phase * (0.55 + fi * 0.25), p.y * (0.8 + fi * 0.45) + fi * 4.1);
    float sway = noise(vec2(q.x * 0.5, fi * 7.0 + t * 0.03)) * 3.0 + noise(vec2(q.x * 1.6 + fi * 9.0, 3.0)) * 0.8;
    float d = abs(fract((q.y + sway) * 0.5) - 0.5) * 2.0;
    float core = exp(-d * d * (30.0 + fi * 22.0));
    float glow = exp(-d * d * 6.0) * 0.25;
    float mask = smoothstep(0.25, 0.85, noise(vec2(q.x * 0.3 + fi * 11.0, fi * 3.0 + t * 0.02)));
    float h = fi * 0.27 + q.x * 0.035 + sway * 0.08 + t * 0.02 + dot(pal, vec3(0.3, 0.5, 0.2));
    vec3 prism = 0.5 + 0.5 * cos(6.28318 * (h + vec3(0.0, 0.33, 0.67)));
    acc += mix(pal * 1.5 + 0.05, prism, 0.65) * (core + glow) * mask;
  }
  return acc;
}
`;

// ---- walls + ceiling: a calm living cosmos -------------------------------------------------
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
uniform float uTime;
uniform float uFlow;
uniform float uHeight;
uniform float uSB;
uniform float uDir;
uniform float uSoft;
uniform float uStars;
uniform float uNebula;
uniform float uStreak;
uniform float uStreakSpeed;
uniform float uPhase;
uniform vec3 uA[5];
uniform vec3 uB[5];
uniform vec3 uFog;
uniform vec2 uFogRange;
${NOISE}
${STREAK}
vec3 ramp(float k, vec3 c0, vec3 c1, vec3 c2, vec3 c3, vec3 c4) {
  vec3 c = mix(c0, c1, smoothstep(0.0, 0.25, k));
  c = mix(c, c2, smoothstep(0.25, 0.5, k));
  c = mix(c, c3, smoothstep(0.5, 0.75, k));
  return mix(c, c4, smoothstep(0.75, 1.0, k));
}
float starLayer(vec2 p, float scale, float t, float density) {
  vec2 g = p * scale; vec2 id = floor(g); vec2 f = fract(g) - 0.5;
  float h = hash(id);
  if (h < 1.0 - density) return 0.0;
  vec2 off = (vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5) * 0.6;
  float size = 0.035 + 0.06 * hash(id + 11.3);
  float s = smoothstep(size, 0.0, length(f - off));
  float tw = 0.55 + 0.45 * sin(t * (0.8 + 2.4 * hash(id + 5.0)) + h * 80.0);
  return s * tw;
}
void main() {
  float m = smoothstep(-uSoft, uSoft, (vS - uSB) * uDir);
  vec3 c0 = mix(uA[0], uB[0], m); vec3 c1 = mix(uA[1], uB[1], m); vec3 c2 = mix(uA[2], uB[2], m);
  vec3 c3 = mix(uA[3], uB[3], m); vec3 c4 = mix(uA[4], uB[4], m);

  float t = uTime * uFlow;
  vec2 p = vP * 0.16 + vec2(0.0, vKind * 7.3);
  vec2 q = vec2(fbm(p + vec2(t * 0.012, 0.0)), fbm(p + vec2(5.2, 1.3) - vec2(0.0, t * 0.01)));
  float n = fbm(p + 2.0 * q + vec2(t * 0.008, t * 0.005));
  float k = smoothstep(0.2, 0.85, n * 0.75 + q.x * 0.4);
  float cloud = smoothstep(0.3, 0.9, n * 0.8 + q.y * 0.45);
  vec3 col = c0 * 0.12 + ramp(k, c0, c1, c2, c3, c4) * cloud * uNebula;

  // main element: ribbons streaming along the corridor (u runs along the path)
  col += ribbons(vec2(vP.x * 0.22, vP.y * 0.9 + vKind * 5.0), uPhase, t * uStreakSpeed, c3) * uStreak * 0.85;

  vec2 sp = vP + vec2(vKind * 31.0, 0.0);
  float st = starLayer(sp, 2.2, t, uStars) + 0.55 * starLayer(sp + 9.0, 5.4, t * 1.3, uStars * 1.3);
  col += st * mix(vec3(1.0, 0.95, 0.85), c4 * 1.4, 0.35) * 0.6;

  float y = vWorld.y;
  float tone = 1.0;
  if (vKind > 0.5) {
    tone = 0.82;
  } else {
    float lo = smoothstep(0.0, 0.8, y);
    float hi = 1.0 - smoothstep(uHeight - 1.0, uHeight, y) * 0.4;
    tone = mix(0.45, 1.0, lo) * hi;
    col = mix(col, vec3(0.05, 0.045, 0.045), (1.0 - smoothstep(0.08, 0.15, y)) * 0.85);
  }
  col *= tone;
  float f = smoothstep(uFogRange.x, uFogRange.y, vView);
  col = mix(col, uFog, f);
  gl_FragColor = vec4(col, 1.0);
}
`;

// ---- floor: water --------------------------------------------------------------------------
// Local coordinates: the floor mesh is rotated -90deg about X, so local xy = (world x, -world z).
export const WATER_VERTEX = (planar: boolean) => /* glsl */ `
${planar ? "uniform mat4 textureMatrix; varying vec4 vProj;" : ""}
varying vec2 vW;
varying vec3 vWorld;
varying float vView;
void main() {
  ${planar ? "vProj = textureMatrix * vec4(position, 1.0);" : ""}
  vW = position.xy;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vec4 mv = viewMatrix * wp;
  vView = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

export const WATER_FRAGMENT = (planar: boolean) => /* glsl */ `
precision highp float;
${planar ? "uniform sampler2D tDiffuse; uniform vec3 color; varying vec4 vProj;" : ""}
varying vec2 vW;
varying vec3 vWorld;
varying float vView;
uniform float uTime;
uniform float uFlow;
uniform float uRipple;
uniform float uReflect;
uniform float uWalk;
uniform float uStreak;
uniform float uStreakSpeed;
uniform float uWaterT;
uniform float uAgit;
uniform float uAgitScale;
uniform vec2 uViewer;
uniform vec3 uTint;
uniform vec3 uFog;
uniform vec2 uFogRange;
uniform vec3 uGlow[4];
uniform vec3 uGlowCol[4];
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
${STREAK}
// surface slope: slow swells on a gently warped surface, finer ripples, and rings spreading from the viewer;
// movement (uAgit) adds choppier ripples that settle back after a moment
vec2 slope(vec2 p0, float t) {
  vec2 p = p0 + 0.3 * vec2(noise(p0 * 0.6 + t * 0.07), noise(p0 * 0.6 + 5.0 - t * 0.06)) + vec2(t * 0.05, t * 0.02); // slow current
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
  float t = uWaterT;
  vec2 g = slope(vW, t) * uRipple;
  vec3 V = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 2.0);
  float refl = uReflect * (0.35 + 0.65 * fres);
  vec3 col = uTint * 0.12;
  ${planar ? `
  vec2 uvR = vProj.xy / vProj.w + g * 0.03;
  vec2 o = g * 0.006;
  vec3 r = texture2D(tDiffuse, uvR).rgb * 0.6 + texture2D(tDiffuse, uvR + o).rgb * 0.2 + texture2D(tDiffuse, uvR - o).rgb * 0.2;
  col += r * 1.15 * refl;
  col += ribbons(vec2(vW.x * 0.3, vW.y * 0.6) + g * 1.2, t * 0.35, t * uStreakSpeed, uTint * 1.3) * uStreak * 0.3;
  ` : `
  float sky = smoothstep(0.25, 0.8, noise(vW * 0.35 + g * 1.5 + t * 0.03));
  vec3 r = mix(uTint * 0.6, uTint * 1.7, sky);
  r += ribbons(vec2(vW.x * 0.3, vW.y * 0.6) + g * 1.6, t * 0.35, t * uStreakSpeed, uTint * 1.3) * uStreak * 1.5;
  for (int i = 0; i < 4; i++) {
    vec2 dd = vW - uGlow[i].xy;
    r += uGlowCol[i] * exp(-dot(dd, dd) / 3.4) * uGlow[i].z * 1.5 * (1.0 + 0.6 * length(g));
  }
  col += r * 0.85 * refl;
  `}
  col += vec3(1.0, 0.92, 0.78) * smoothstep(0.12, 0.45, length(g)) * 0.06 * (0.4 + fres); // glints on ripple crests
  float f = smoothstep(uFogRange.x, uFogRange.y, vView);
  col = mix(col, uFog, f);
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
