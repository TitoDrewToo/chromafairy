// Shaders for the Flow Gallery: one sky dome and an infinite water plane (no corridor box), live paintings, starlight.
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


// ---- deep sky: the backdrop and the floor's mirror call skyColor(direction) ------------------------------
// The cosmos is a function of VIEW DIRECTION (a far field), so it reads as infinitely far away, one continuous dome
// with the paintings floating in it. Layers: turbulent nebula clouds at three depths (big soft masses, filaments, thin wisps) with dark
// dust lanes (ref 7), a dense star field with sparse four-point sparkle stars, and, only while walking, faint radial
// speed streaks. Each cloud layer is offset by the visitor's continuous travel (uDisp) scaled by its depth, so near
// wisps stream past faster than far clouds; uDisp never jumps at the loop seam.
// Exported on its own so scripts/flow-gallery-stills can render the exact same function offline.
export const SKY = /* glsl */ `
uniform float uTime;
uniform float uFlow;
uniform float uSB;
uniform float uDir;
uniform float uSoft;
uniform vec3 uA[5];
uniform vec3 uB[5];
uniform float uSat;
uniform float uBright;
uniform float uCloud;
uniform float uCloudScale;
uniform float uFilament;
uniform float uFilOct;
uniform float uDust;
uniform float uPara;
uniform float uDrift;
uniform float uStars;
uniform float uSparkle;
uniform float uWarp;
uniform float uWarpT;
uniform vec3 uFwd;
uniform vec3 uDisp;
vec3 gP0; vec3 gP1; vec3 gP2; vec3 gP3; vec3 gP4;
float h13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float n3(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1.0, 0.0, 0.0)), f.x), mix(h13(i + vec3(0.0, 1.0, 0.0)), h13(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(h13(i + vec3(0.0, 0.0, 1.0)), h13(i + vec3(1.0, 0.0, 1.0)), f.x), mix(h13(i + vec3(0.0, 1.0, 1.0)), h13(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
float fbm3(vec3 p, float oct) {
  float v = 0.0; float a = 0.5;
  for (int i = 0; i < 6; i++) { if (float(i) >= oct) break; v += a * n3(p); p = p * 2.03 + vec3(5.1, 1.7, 9.3); a *= 0.5; }
  return v;
}
// ridged (turbulent) fbm: thin bright creases = filaments
float rfbm(vec3 p, float oct) {
  float v = 0.0; float a = 0.5;
  for (int i = 0; i < 6; i++) { if (float(i) >= oct) break; float r = 1.0 - abs(2.0 * n3(p) - 1.0); v += a * r * r; p = p * 2.07 + vec3(3.7, 8.1, 2.9); a *= 0.52; }
  return v;
}
vec3 palette(float k, float m) {
  vec3 c = mix(mix(uA[0], uB[0], m), mix(uA[1], uB[1], m), smoothstep(0.0, 0.25, k));
  c = mix(c, mix(uA[2], uB[2], m), smoothstep(0.25, 0.5, k));
  c = mix(c, mix(uA[3], uB[3], m), smoothstep(0.5, 0.75, k));
  return mix(c, mix(uA[4], uB[4], m), smoothstep(0.75, 1.0, k));
}
vec3 ramp(float k) {
  vec3 c = mix(gP0, gP1, smoothstep(0.0, 0.25, k));
  c = mix(c, gP2, smoothstep(0.25, 0.5, k));
  c = mix(c, gP3, smoothstep(0.5, 0.75, k));
  return mix(c, gP4, smoothstep(0.75, 1.0, k));
}
// ref 7's nebula hues as an open gradient (k in 0..1, no wrap): teal, deep blue, violet, magenta, coral, amber.
// Neighbours always blend cleanly (no olive from teal + amber, no amber seam between magenta and violet).
vec3 cosmic(float k) {
  float x = clamp(k, 0.0, 1.0) * 5.0;
  vec3 c0 = vec3(0.05, 0.78, 0.74); vec3 c1 = vec3(0.12, 0.42, 0.95); vec3 c2 = vec3(0.5, 0.3, 0.95);
  vec3 c3 = vec3(0.96, 0.22, 0.62); vec3 c4 = vec3(1.0, 0.38, 0.3); vec3 c5 = vec3(1.0, 0.62, 0.2);
  vec3 c = mix(c0, c1, smoothstep(0.0, 1.0, x));
  c = mix(c, c2, smoothstep(1.0, 2.0, x)); c = mix(c, c3, smoothstep(2.0, 3.0, x));
  c = mix(c, c4, smoothstep(3.0, 4.0, x));
  return mix(c, c5, smoothstep(4.0, 5.0, x));
}
// saturated sky colour: the cosmic hues biased toward the wing palette (re-saturated; wing palettes arrive tamed)
vec3 skyCol(float k) {
  vec3 w = ramp(clamp(k, 0.0, 1.0) * 0.75 + 0.25);
  float lw = dot(w, vec3(0.299, 0.587, 0.114));
  w = max(vec3(0.0), lw + (w - lw) * 2.6);
  w /= max(0.08, max(w.r, max(w.g, w.b)));
  vec3 c = mix(cosmic(k), w, 0.2);
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  return max(vec3(0.0), l + (c - l) * uSat);
}

// one star layer on the sphere: a jittered point per 3D cell, never thinner than about a pixel (no shimmer)
float stars(vec3 d, float K, float dens, float size, float px, float t) {
  vec3 q = d * K; vec3 id = floor(q); vec3 f = q - id;
  float h = h13(id);
  if (h > dens) return 0.0;
  vec3 c = 0.25 + 0.5 * vec3(h13(id + 3.1), h13(id + 7.7), h13(id + 1.3));
  float r = max(size, px * K * 0.85);
  float dd = length(f - c);
  float tw = 0.6 + 0.4 * sin(t * (0.8 + 2.4 * h13(id + 5.0)) + h * 80.0);
  float b = pow(h13(id + 9.0), 2.2);                     // most stars faint, a few bright
  return exp(-dd * dd / (r * r) * 2.5) * (size * size) / (r * r) * tw * (0.45 + 2.2 * b);
}
// sparse four-point sparkle stars (ref 7): fixed in the sky, thin spikes in the local tangent frame
vec3 sparkles(vec3 d, float px, float t) {
  float K = 9.0;
  vec3 q = d * K; vec3 id = floor(q);
  float h = h13(id + 41.0);
  if (h > uSparkle) return vec3(0.0);
  vec3 v = q - (id + 0.3 + 0.4 * vec3(h13(id + 2.0), h13(id + 4.0), h13(id + 6.0)));
  float dn = dot(v, d);
  vec3 vt = v - d * dn;
  vec3 ft = normalize(cross(d, vec3(0.0, 1.0, 0.0)) + 1e-4); vec3 fb = cross(ft, d);
  vec2 s = vec2(dot(vt, ft), dot(vt, fb));
  float w = max(0.012, px * K * 0.7);
  float spk = exp(-abs(s.x) / w) * exp(-abs(s.y) * 9.0) + exp(-abs(s.y) / w) * exp(-abs(s.x) * 9.0);
  float core = exp(-dot(s, s) / (w * w) * 1.5);
  float tw = 0.75 + 0.25 * sin(t * (0.5 + h13(id) * 1.5) + h * 40.0);
  vec3 col = mix(vec3(1.0, 0.96, 0.9), skyCol(h13(id + 8.0)), 0.35);
  return col * (spk * 0.55 + core * 1.6) * exp(-dn * dn * 6.0) * tw;
}

// turbulent nebula clouds at three depths (ref 7). Each layer is noise sampled on a sphere of radius R around the
// visitor, offset by their continuous travel (uDisp), so near wisps stream past faster than far clouds and the
// arrangement changes along the hall without a seam. At rest everything drifts slowly (uDrift).
vec3 clouds(vec3 d, float t, out float lit) {
  vec3 drift = vec3(0.35, 0.08, -1.0) * t * 0.25 * uDrift;                     // about a quarter of walking pace
  float S = uCloudScale;
  // far layer: where the big billowing masses live (leaves plenty of black space)
  float A0 = 2.7 / S;
  vec3 p0 = d * A0 + (uDisp + drift) * (A0 / 110.0) * uPara;
  vec3 w0 = vec3(fbm3(p0 * 0.8, 2.0), fbm3(p0 * 0.8 + 5.3, 2.0), fbm3(p0 * 0.8 + 9.1, 2.0)) - 0.5;
  float big = fbm3(p0 + w0 * 1.8, 3.0);
  float region = smoothstep(0.4, 0.62, fbm3(p0 * 0.55 + w0 * 0.5 + 23.0, 2.0) + 0.1 * smoothstep(0.1, 0.55, d.y));   // a little more cloud overhead
  // mid layer: turbulent filaments = contour creases of a strongly domain-warped fbm, broken into feathery strands
  float A1 = 5.2 / S;
  vec3 p1 = d * A1 + (uDisp + drift * 1.4) * (A1 / 45.0) * uPara;
  vec3 w1 = (vec3(fbm3(p1 * 0.6 + 1.7, 3.0), fbm3(p1 * 0.6 + 7.7, 3.0), fbm3(p1 * 0.6 + 3.3, 3.0)) - 0.5) * 3.0;
  float f1 = fbm3(p1 + w1, uFilOct);
  float crease = 1.0 - abs(2.0 * f1 - 1.0);
  float strands = rfbm(p1 * 3.2 + w1 * 1.5, max(1.0, uFilOct - 2.0));
  float fil = pow(crease, 3.0) * (0.15 + 1.5 * strands * strands);
  float filMask = smoothstep(0.38, 0.64, fbm3(p1 * 0.4 + w1 * 0.2 + 29.0, 2.0) + 0.05 * smoothstep(0.15, 0.6, d.y)) * (0.3 + 0.7 * region);
  float filD = fil * filMask * uFilament;
  // big masses carry the same turbulent texture (no flat fog): soft body x strands x billow
  float billow = fbm3(p0 * 3.1 + w1 * 0.6, 3.0);
  float mass = smoothstep(0.32, 0.74, big) * region * (0.04 + 1.0 * billow * billow + 0.9 * strands * crease);
  // near layer: thin wisps that stream past while walking
  float A2 = 9.5 / S;
  vec3 p2 = d * A2 + (uDisp + drift * 2.0) * (A2 / 14.0) * uPara;
  float f2 = fbm3(p2 + w1 * 0.8, min(uFilOct, 3.0));
  float wisp = pow(1.0 - abs(2.0 * f2 - 1.0), 5.0) * (0.2 + 1.3 * strands);
  float wispD = wisp * 1.1 * smoothstep(0.42, 0.72, n3(p2 * 0.3 + 50.0)) * uFilament;
  // dark dust lanes cutting through the bright gas
  float lane = smoothstep(0.42, 0.72, rfbm(p0 * 1.9 + w0 * 1.4 + 70.0, 3.0)) * uDust;
  // smooth hue field: large patches of teal / magenta / amber / violet, small shifts along the strands
  float k = clamp((n3(p0 * 0.8 + w0 * 1.2 + 3.0) - 0.22) / 0.56, 0.0, 1.0) + 0.1 * (f1 - 0.5) + 0.35 * (n3(p1 * 0.5 + w1 * 0.3 + 61.0) - 0.5);   // smooth hue field, mixed within each cloud
  vec3 c0 = skyCol(k); vec3 c1 = skyCol(k + 0.1 * (strands - 0.3) + 0.06); vec3 c2 = skyCol(k + 0.12);
  vec3 col = c0 * mass * 1.2 + c1 * filD * 1.3 + c2 * wispD * 0.8;
  col += c0 * smoothstep(0.3, 0.8, big) * region * 0.025;                                // faint glow around masses
  lit = clamp(mass * 0.7 + filD * 0.5, 0.0, 1.5);
  col += mix(c0, vec3(1.0), 0.5) * pow(clamp(lit, 0.0, 1.0), 3.0) * 0.4;               // hot cores (tinted, not white blobs)
  col *= 1.0 - 0.85 * lane * smoothstep(0.02, 0.2, mass + filD);
  return col * uCloud;
}

// warp: faint radial speed streaks out of the vanishing direction, only while walking (fades within ~2s)
vec3 warp(vec3 d) {
  float c = dot(d, uFwd);
  if (c <= 0.02) return vec3(0.0);
  vec3 side = normalize(cross(uFwd, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(side, uFwd);
  vec3 perp = d - uFwd * c;
  float rho = length(perp) / c;
  float az = atan(dot(perp, up), dot(perp, side));
  float lr = log(rho + 0.02);
  float s1 = n3(vec3(cos(az) * 60.0, sin(az) * 60.0, lr * 1.6 - uWarpT * 2.4));
  float s2 = n3(vec3(cos(az) * 140.0, sin(az) * 140.0, lr * 2.4 - uWarpT * 3.2));
  float streak = pow(s1, 9.0) * 0.6 + pow(s2, 11.0) * 0.45;
  float fade = smoothstep(0.05, 0.6, rho) * (1.0 - smoothstep(3.5, 8.0, rho));
  vec3 col = mix(vec3(0.85, 0.92, 1.0), skyCol(n3(vec3(cos(az) * 2.0, sin(az) * 2.0, 0.3))), 0.45);
  return col * streak * fade * uWarp;
}

// direction -> colour. m = palette crossfade between the current and next wing.
vec3 skyColor(vec3 dir, float m) {
  gP0 = mix(uA[0], uB[0], m); gP1 = mix(uA[1], uB[1], m); gP2 = mix(uA[2], uB[2], m); gP3 = mix(uA[3], uB[3], m); gP4 = mix(uA[4], uB[4], m);
  vec3 d = normalize(dir);
  float px = length(fwidth(d));
  float t = uTime * uFlow;
  float lit;
  vec3 col = vec3(0.004, 0.005, 0.009) + clouds(d, t, lit);
  // dense B-D style star field: three depths, varied brightness, a little denser inside the clouds
  float sd = uStars * (1.0 + 0.6 * clamp(lit, 0.0, 1.0));
  float st = stars(d, 60.0, sd * 0.6, 0.09, px, t) + stars(d, 140.0, sd, 0.07, px, t * 1.3) * 0.8 + stars(d + 0.37, 300.0, sd * 1.4, 0.06, px, t * 0.7) * 0.6 + stars(d + 0.71, 520.0, sd * 1.6, 0.05, px, t * 0.9) * 0.4;
  col += st * mix(vec3(1.0, 0.95, 0.88), skyCol(h13(floor(d * 140.0))), 0.3);
  col += sparkles(d, px, t);
  if (uWarp > 0.001) col += warp(d);
  col *= uBright;
  return 1.0 - exp(-col * 1.25);
}
`;

// ---- the backdrop: one continuous sky dome plus an infinite black water plane -------------------------------
// No corridor box: a camera-centred sphere is drawn first (no depth), and each pixel resolves its view direction.
// Upward directions show the sky; downward ones hit the plane y = 0, an infinite obsidian water surface whose
// procedural mirror reflects the sky (mirrored direction) and the four nearest paintings. Ripples and the mirror
// fade with distance and the horizon melts into the sky through a soft haze line. Water coordinates are the
// visitor's continuous (unwrapped) world position, so the ripples never jump at the loop seam.
export const BACKDROP_VERTEX = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const mirrorPaintings = [0, 1, 2, 3].map((i) => /* glsl */ `
  {
    vec3 n = vec3(uPC[${i}].z, 0.0, uPC[${i}].w);
    vec3 C = vec3(uPC[${i}].x, 1.6, uPC[${i}].y);
    float dn = dot(R, n);
    float tp = abs(dn) > 1e-4 ? dot(C - P, n) / dn : -1.0;
    vec3 hit = P + R * max(tp, 0.0);
    vec2 rel = hit.xz - uPC[${i}].xy;
    vec2 q = vec2(dot(rel, vec2(uPC[${i}].w, -uPC[${i}].z)) / uPS[${i}].x, (hit.y - 1.6) / uPS[${i}].y);
    vec3 tx = texture2D(uPT${i}, clamp(q + 0.5, 0.0, 1.0)).rgb; // sampled outside the branch so mip derivatives stay valid
    // only a loaded painting reflects (no colour-glow stand-in: it read as a lamp), weighted by uPW, which the
    // engine crossfades as paintings enter and leave the mirrored set, so reflections never pop
    if (tp > 0.0 && tp < tBest && uPHas[${i}] > 1.5 && uPW[${i}] > 0.002 && abs(q.x) < 0.53 && abs(q.y) < 0.53) {
      bool inArt = abs(q.x) < 0.5 && abs(q.y) < 0.5;
      paint = inArt ? tx : vec3(0.1, 0.08, 0.06); paintA = uPW[${i}]; tBest = tp;
    }
  }`).join("\n");

export const BACKDROP_FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vWorld;
uniform float uM;
uniform float uRipple;
uniform float uReflect;
uniform float uDark;
uniform float uWalk;
uniform float uWaterT;
uniform float uAgit;
uniform float uAgitScale;
uniform vec4 uPC[4];
uniform vec3 uPS[4];
uniform float uPHas[4];
uniform float uPW[4];
uniform sampler2D uPT0;
uniform sampler2D uPT1;
uniform sampler2D uPT2;
uniform sampler2D uPT3;
${SKY}
// water surface slope in continuous world xz; movement (uAgit) adds choppier ripples that settle back
vec2 slope(vec2 p0, vec2 viewer, float t) {
  vec2 p = p0 + 0.3 * vec2(sin(p0.x * 0.6 + p0.y * 0.9 + t * 0.07), sin(p0.y * 1.3 + p0.x * 0.5 - t * 0.06)) + vec2(t * 0.05, 0.0);
  vec2 g = vec2(0.0);
  vec2 k1 = vec2(1.9, 0.99); g += k1 * 0.45 * cos(dot(k1, p) + t * 0.55);
  vec2 k2 = vec2(0.9, 2.28); g += k2 * 0.38 * cos(dot(k2, p) - t * 0.45 + 1.3);
  vec2 k3 = vec2(3.1, -2.2); g += k3 * 0.2 * cos(dot(k3, p) + t * 0.9 + 2.1);
  vec2 k4 = vec2(4.3, -3.4); g += k4 * 0.12 * cos(dot(k4, p) - t * 0.8 + 4.2);
  vec2 k5 = vec2(5.6, 2.9); g += k5 * 0.1 * uAgit * uAgitScale * cos(dot(k5, p) + t * 2.1);
  vec2 k6 = vec2(2.4, 6.1); g += k6 * 0.09 * uAgit * uAgitScale * cos(dot(k6, p) - t * 1.9 + 0.7);
  vec2 d = p0 - viewer; float r = length(d) + 0.001;
  g += (d / r) * (cos(r * 7.5 - t * 2.4) * 0.9 + cos(r * 4.0 - t * 1.6) * 0.5) * exp(-r * 0.5) * (uWalk + 0.5 * uAgit) * uAgitScale * 1.5;
  return g * 0.5;
}
void main() {
  vec3 d = normalize(vWorld - cameraPosition);
  // the water plane (computed for every pixel so derivatives in skyColor stay in uniform control flow)
  float dy = min(d.y, -1e-3);
  float dist = cameraPosition.y / -dy;
  vec3 P = cameraPosition + d * dist;                          // current world (for the painting mirror)
  vec2 wc = P.xz + (uDisp.xz - cameraPosition.xz);              // continuous world (for the ripples)
  float near = exp(-dist / 22.0);                               // ripples and the mirror fade with distance
  vec2 g = slope(wc, uDisp.xz, uWaterT) * uRipple * near;
  float k = 0.05 * (0.35 + 1.7 * uAgit);
  vec3 N = normalize(vec3(-g.x * k * 4.0, 1.0, -g.y * k * 4.0));
  vec3 R = reflect(d, N);
  R.y = max(R.y, 0.02); R = normalize(R);
  bool water = d.y < 0.0;
  vec3 sky = skyColor(water ? R : d, uM);
  vec3 col;
  if (water) {
    vec3 paint = vec3(0.0); float paintA = 0.0; float tBest = 40.0;
${mirrorPaintings}
    float fres = pow(1.0 - clamp(-d.y, 0.0, 1.0), 2.0);
    // obsidian: the sky and the paintings are mirrored with the SAME darkening (and then the same fresnel and
    // distance falloff below); paintings a touch darker still, and they fade with the reflected path length
    float obsidian = 0.48 * (1.0 - 0.45 * uAgit);
    vec3 mirror = mix(sky * obsidian, paint * obsidian * 0.9, paintA * exp(-tBest * 0.08));
    float refl = uReflect * (0.55 + 0.45 * fres) * (0.35 + 0.65 * near);
    col = palette(0.0, uM) * (1.0 - uDark) * 0.2 + mirror * refl;
    col += vec3(1.0, 0.92, 0.78) * smoothstep(0.12, 0.45, length(g)) * 0.04 * (0.4 + fres);   // glints on ripple crests
  } else {
    col = sky;
  }
  // horizon: near grazing the water fades into the mirrored sky, and a soft haze line sits on top, so water and
  // sky meet without a seam
  if (water) col = mix(col, sky * 0.85, exp(d.y * 14.0) * 0.9);
  float hz = exp(-abs(d.y) * 30.0);
  vec3 haze = palette(0.5, uM) * 0.12 + vec3(0.045, 0.05, 0.07);
  col = mix(col, max(col, haze), hz * 0.85);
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
