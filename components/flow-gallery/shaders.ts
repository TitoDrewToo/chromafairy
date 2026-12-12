// Shaders for the Flow Gallery: deep sky behind glass walls/ceiling, water floor, live paintings, starlight.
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


// ---- deep sky: walls, ceiling and the floor's mirror all call skyColor(direction) ------------------
// The cosmos is a function of VIEW DIRECTION only (a far field, like a skybox), so it reads as infinitely far
// away and is seamless across the loop by construction. The walls and ceiling are near-invisible glass in front
// of it. Layers, back to front: dense star field (+ one flare star), painterly nebula washes with watercolour
// bleed and grain, two or three huge swept ring arcs with fine striations and luminous cores, and, only while
// walking, radial warp streaks rushing out of the corridor's vanishing direction. The nearer layers yaw slightly
// with the visitor's position on the loop (uPar = 2pi * s / loop length, so the parallax is periodic: no seam).
// Exported on its own so scripts/flow-gallery-stills can render the exact same function offline.
export const SKY = /* glsl */ `
uniform float uTime;
uniform float uFlow;
uniform float uSB;
uniform float uDir;
uniform float uSoft;
uniform vec3 uA[5];
uniform vec3 uB[5];
uniform float uRingN;
uniform float uRingScale;
uniform float uSat;
uniform float uBright;
uniform float uNebula;
uniform float uNebOct;
uniform float uStars;
uniform float uStri;
uniform float uGrain;
uniform float uWarp;
uniform float uWarpT;
uniform vec3 uFwd;
uniform float uPar;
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
vec3 rotY(vec3 d, float a) { float c = cos(a); float s = sin(a); return vec3(c * d.x + s * d.z, d.y, -s * d.x + c * d.z); }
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
// cyclic cosmic gradient: teal, deep blue, violet, magenta, coral, amber
vec3 cosmic(float k) {
  float x = fract(k) * 6.0;
  vec3 c0 = vec3(0.04, 0.66, 0.72); vec3 c1 = vec3(0.12, 0.26, 0.9); vec3 c2 = vec3(0.5, 0.22, 0.92);
  vec3 c3 = vec3(0.95, 0.22, 0.62); vec3 c4 = vec3(1.0, 0.42, 0.32); vec3 c5 = vec3(1.0, 0.7, 0.26);
  vec3 c = mix(c0, c1, smoothstep(0.0, 1.0, x));
  c = mix(c, c2, smoothstep(1.0, 2.0, x)); c = mix(c, c3, smoothstep(2.0, 3.0, x));
  c = mix(c, c4, smoothstep(3.0, 4.0, x)); c = mix(c, c5, smoothstep(4.0, 5.0, x));
  return mix(c, c0, smoothstep(5.0, 6.0, x));
}
// saturated sky colour: the cosmic gradient biased toward the wing palette (re-saturated, the palette is tamed)
vec3 skyCol(float k) {
  vec3 w = ramp(fract(k * 0.5 + 0.5) * 0.8 + 0.2);
  float lw = dot(w, vec3(0.299, 0.587, 0.114));
  w = max(vec3(0.0), lw + (w - lw) * 2.6);
  w /= max(0.08, max(w.r, max(w.g, w.b)));
  vec3 c = mix(cosmic(k), w * 0.95, 0.3);
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  return max(vec3(0.0), l + (c - l) * uSat);
}

// one star layer on the sphere: jittered point per 3D cell, never thinner than ~a pixel (no shimmer)
float stars(vec3 d, float K, float dens, float size, float px, float t) {
  vec3 q = d * K; vec3 id = floor(q); vec3 f = q - id;
  float h = h13(id);
  if (h > dens) return 0.0;
  vec3 c = 0.25 + 0.5 * vec3(h13(id + 3.1), h13(id + 7.7), h13(id + 1.3));
  float r = max(size, px * K * 0.9);
  float e = (size * size) / (r * r);
  float dd = length(f - c);
  float tw = 0.75 + 0.25 * sin(t * (0.6 + 2.0 * h13(id + 5.0)) + h * 60.0);
  return exp(-dd * dd / (r * r) * 2.5) * e * tw * (0.4 + 0.6 * h13(id + 9.0));
}

// a planetary ring system seen at a grazing angle (refs 1-2). The virtual eye sits at the origin; the ring is centred
// at C in a plane with normal N. Close to edge-on, the near side becomes a huge arc sweeping across the sky and the
// far side folds into thin lines toward the plane's horizon.
vec3 ring(vec3 d, vec3 C, vec3 N, float rIn, float rOut, float id, float hue, float t) {
  float hgt = -dot(C, N);
  if (hgt < 0.0) { N = -N; hgt = -hgt; }
  vec3 Uc = C + N * hgt;
  float D = length(Uc);
  vec3 U = Uc / max(D, 1e-4);
  float dn = dot(d, N);
  if (dn > -1e-4) return vec3(0.0);
  float tt = hgt / -dn;
  vec3 V = cross(N, U);
  vec3 P = d * tt;
  vec2 q = vec2(dot(P, U) - D, dot(P, V));
  // curl: a gentle in-plane warp bends the bands into long S curves; drifts very slowly
  vec2 w = vec2(n3(vec3(q / rOut * 0.55, id + t * 0.004)), n3(vec3(q / rOut * 0.55 + 5.2, id - t * 0.004))) - 0.5;
  q += w * rOut * 0.32;
  float r = length(q);
  float u = (r - rIn) / (rOut - rIn);
  float a = atan(q.y, q.x);
  float fw = max(fwidth(u), 1e-4);
  float inside = smoothstep(-fw, fw, u) * (1.0 - smoothstep(1.0 - fw, 1.0 + fw, u));
  float outside = u < 0.0 ? -u : max(0.0, u - 1.0);
  // radial density: broad bands with a few Cassini-like gaps, then fine striations (faded out by fwidth, no moire)
  float dens = 0.3 + 0.7 * smoothstep(0.15, 0.6, n3(vec3(u * 6.0, id * 3.7, 0.5)));
  dens *= 0.7 + 0.3 * n3(vec3(u * 21.0, id, 2.0));
  float stri = 1.0; float f = 47.0;
  for (int i = 0; i < 3; i++) {
    if (float(i) >= uStri) break;
    float s = 0.5 + 0.5 * sin(u * f + 5.0 * n3(vec3(u * f * 0.09, id + float(i), 4.0)));
    stri *= mix(1.0, 0.4 + 0.6 * s, clamp(1.4 - fw * f * 0.7, 0.0, 1.0));
    f *= 2.7;
  }
  float core = exp(-pow((u - 0.16) / 0.12, 2.0)) + 0.5 * exp(-pow((u - 0.62) / 0.06, 2.0)) + 0.6 * exp(-pow((u - 0.985) / max(0.012, fw), 2.0));   // luminous cores + a thin bright outer rim
  float sweep = 0.08 + 0.92 * smoothstep(-0.3, 0.9, cos(a - 3.14159 - (hue - 0.3) * 2.5));   // the near side sweeps: an arc, not a hoop
  float far = 1.0 - smoothstep(4.0, 20.0, tt);
  float k = hue + u * 0.45 + 0.05 * sin(a * 2.0 + id);
  vec3 col = skyCol(k);
  col = mix(col, col * 0.45 + vec3(0.96, 0.93, 0.9) * 0.75, clamp(core, 0.0, 1.0) * 0.5);
  vec3 band = col * inside * dens * stri * (0.85 + 1.7 * core);
  vec3 glow = skyCol(k + 0.1) * exp(-outside * 16.0) * (1.0 - inside) * 0.18;
  return (band + glow) * sweep * far;
}

// painterly nebula: a broad river of colour with brush-stroke streaks along it (ref 6), watercolour edge pooling,
// bleed and dust lanes, plus sparse faint clouds elsewhere. 3D noise on the direction: no seams, no poles.
vec3 nebula(vec3 d, float t) {
  vec3 axis = normalize(vec3(0.7, 0.28, 0.66));          // the river arcs overhead and down both headings' skies
  vec3 p = d * 1.5;
  float wo = clamp(uNebOct - 2.0, 1.0, 3.0);                                 // the governor thins these with uNebOct
  vec3 wq = vec3(fbm3(p * 1.2 + vec3(0.0, 0.0, t * 0.006), wo), fbm3(p * 1.2 + vec3(4.1, 2.3, 1.7), wo), fbm3(p * 1.2 + vec3(8.2, 6.1, 3.3), wo)) - 0.5;
  vec3 pw = p + wq * 1.1;
  float n = fbm3(pw * 1.5, uNebOct);
  float across = dot(d, axis);
  vec3 sq = (d - axis * across) * 1.3 + axis * across * 6.0 + wq * 0.8;     // stretched along the river: strokes
  float strokes = fbm3(sq * 1.7 + 3.0, uNebOct);
  float lat = across + (n - 0.5) * 0.55;
  float river = exp(-lat * lat * 9.0);
  float edge = n * 0.55 + strokes * 0.6;
  float body = smoothstep(0.3, 0.78, edge);
  float mass = body * river + smoothstep(0.64, 0.9, n) * 0.3 * (1.0 - river);
  float rim = (smoothstep(0.5, 0.55, edge) - smoothstep(0.55, 0.68, edge)) * river;   // pigment pooling at wash edges
  float bleed = fbm3(pw * 7.0 + 11.0, max(1.0, uNebOct - 2.0));
  float lane = smoothstep(0.6, 0.8, fbm3(pw * 2.1 + 21.0, wo));
  float k = 0.82 - abs(lat) * 1.35 + (n3(pw * 1.1 + 3.0) - 0.5) * 0.35;      // amber core, magenta, violet, teal outward
  float amt = mass * (0.55 + 0.7 * bleed) + rim * 0.6 * uGrain;
  amt *= 1.0 - 0.35 * lane;
  amt *= 0.85 + 0.3 * uGrain * n3(d * 260.0);                                 // pigment granulation
  vec3 col = mix(skyCol(0.2 + 0.15 * n), skyCol(k), smoothstep(0.15, 0.7, amt));   // thin wash = blue/violet, dense = warm (never muddy brown)
  vec3 deep = mix(vec3(0.008, 0.012, 0.04), vec3(0.03, 0.01, 0.05), n3(p * 2.0)) + skyCol(k) * river * 0.015;
  return deep + col * amt * uNebula;
}

// warp: radial streaks rushing out of the vanishing direction while walking (refs 3-5)
vec3 warp(vec3 d, float px) {
  float c = dot(d, uFwd);
  if (c <= 0.02) return vec3(0.0);
  vec3 side = normalize(cross(uFwd, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(side, uFwd);
  vec3 perp = d - uFwd * c;
  float rho = length(perp) / c;                                  // screen-like radius from the vanishing point
  float az = atan(dot(perp, up), dot(perp, side));
  float lr = log(rho + 0.02);
  float tt = uWarpT;                                              // signed: streaks rush out walking forward, in walking back
  float s1 = n3(vec3(cos(az) * 30.0, sin(az) * 30.0, lr * 1.4 - tt * 2.2));
  float s2 = n3(vec3(cos(az) * 90.0, sin(az) * 90.0, lr * 2.2 - tt * 3.1));
  float s0 = n3(vec3(cos(az) * 5.0, sin(az) * 5.0, lr * 0.7 - tt * 1.4));     // soft colour sprays (bokeh blur)
  float streak = pow(s1, 5.0) * 1.8 + pow(s2, 7.0) * 1.5 + smoothstep(0.45, 0.95, s0) * 0.55;
  float hueN = n3(vec3(cos(az) * 2.2, sin(az) * 2.2, 0.3 + lr * 0.2));
  vec3 col = skyCol(hueN * 1.6 + 0.1);
  float ramp_r = smoothstep(0.03, 0.5, rho) * (1.0 - smoothstep(3.5, 8.0, rho));
  vec3 centre = skyCol(0.15) * exp(-rho * 3.5) * 0.5;                // soft glow at the vanishing point
  return (col * streak * ramp_r + centre) * uWarp;
}

// direction -> colour. m = palette crossfade between the current and next wing.
vec3 skyColor(vec3 dir, float m) {
  gP0 = mix(uA[0], uB[0], m); gP1 = mix(uA[1], uB[1], m); gP2 = mix(uA[2], uB[2], m); gP3 = mix(uA[3], uB[3], m); gP4 = mix(uA[4], uB[4], m);
  vec3 d = normalize(dir);
  float px = length(fwidth(d));
  float t = uTime * uFlow;
  vec3 col = nebula(rotY(d, 0.16 * sin(uPar + 1.0) - 0.08 * cos(2.0 * uPar)), t);
  vec3 ds = rotY(d, 0.05 * sin(uPar));
  float st = stars(ds, 70.0, uStars, 0.1, px, t) * 0.8 + stars(ds, 160.0, uStars * 1.3, 0.08, px, t * 1.3) * 0.55 + stars(ds + 0.37, 330.0, uStars * 1.6, 0.06, px, t * 0.7) * 0.4;
  st += stars(ds, 16.0, uStars * 0.5, 0.05, px, t) * 1.6;               // a few brighter stars
  col += st * 1.5 * mix(vec3(1.0, 0.95, 0.88), skyCol(h13(floor(ds * 70.0))), 0.3);
  // one soft flare star with four long spikes
  vec3 fs = normalize(vec3(-0.55, 0.42, -0.72));
  vec3 ft = normalize(cross(fs, vec3(0.0, 1.0, 0.0))); vec3 fb = cross(ft, fs);
  vec3 dr = rotY(d, 0.1 * sin(uPar + 2.0));
  if (dot(dr, fs) > 0.9) {
    vec2 fp = vec2(dot(dr, ft), dot(dr, fb)) / max(0.2, dot(dr, fs));
    float fr = length(fp);
    float spikes = exp(-abs(fp.x) * 900.0) * exp(-abs(fp.y) * 25.0) + exp(-abs(fp.y) * 900.0) * exp(-abs(fp.x) * 25.0);
    col += vec3(1.0, 0.82, 0.55) * (exp(-fr * fr * 9000.0) * 2.5 + exp(-fr * 60.0) * 0.18 + spikes * 0.7);
  }
  // huge swept ring arcs (refs 1-2): each yaws a little with position along the loop
  float S = uRingScale;
  if (uRingN > 0.5) col += ring(rotY(d, 0.3 * sin(uPar + 0.4) + t * 0.0008), vec3(-1.391, 1.124, -2.409), vec3(0.599, 0.699, 0.391), 1.0 * S, 2.5 * S, 1.0, 0.02, t);
  if (uRingN > 1.5) col += ring(rotY(d, 0.25 * sin(uPar + 2.5) - t * 0.0006), vec3(2.770, 1.600, -0.097), vec3(-0.669, 0.527, -0.524), 1.2 * S, 2.6 * S, 2.0, 0.24, t);
  if (uRingN > 2.5) col += ring(rotY(d, 0.2 * sin(uPar + 4.4) + t * 0.0005), vec3(0.503, 0.776, 2.854), vec3(-0.869, 0.339, -0.359), 0.9 * S, 2.3 * S, 3.0, 0.7, t);
  if (uWarp > 0.001) col += warp(d, px);
  col *= uBright;
  col *= 1.0 + (n3(d * 700.0) - 0.5) * 0.16 * uGrain;                    // paper grain
  return 1.0 - exp(-col * 1.2);
}
`;

// ---- walls + ceiling: near-invisible glass in front of the deep sky -----------------------------------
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
uniform float uGlass;
uniform float uPanel;
uniform vec3 uFog;
uniform vec2 uFogRange;
${SKY}
float line(float x, float w) { float f = max(fwidth(x), 1e-4); return 1.0 - smoothstep(w * f, (w + 1.2) * f, abs(x)); }
void main() {
  float m = smoothstep(-uSoft, uSoft, (vS - uSB) * uDir);
  vec3 d = normalize(vWorld - cameraPosition);
  vec3 col = skyColor(d, m) * 0.94;                           // glass absorbs a little
  // glass: faint edge lines at the corners and panel joints, a faint sheen at grazing angles
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  float fres = pow(1.0 - abs(dot(n, d)), 5.0);
  float e;
  if (vKind > 0.5) e = line(vP.y - uHalf, 0.6) + line(vP.y + uHalf, 0.6);
  else e = line(vWorld.y, 0.8) + line(vWorld.y - uHeight, 0.6);
  float pj = vS / uPanel; e += 0.45 * line(pj - floor(pj + 0.5), 0.3);
  float near = 1.0 - smoothstep(uFogRange.x * 0.4, uFogRange.y, vView);
  col += vec3(0.78, 0.84, 0.92) * (min(e, 1.0) * 0.16 * near + fres * 0.05) * uGlass;
  gl_FragColor = vec4(col, 1.0);
}
`;

// ---- floor: black water with a procedural mirror (deep sky + the nearest paintings) -------------------------------------------------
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
uniform float uPeriod;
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
${SKY}
// surface slope in path coordinates (x = arclength, y = lateral). Wave numbers along the path are quantised so the
// water repeats exactly over the loop (no seam). Movement (uAgit) adds choppier ripples that settle back.
float qk(float k) { return max(1.0, floor(k * uPeriod / 6.28318 + 0.5)) * 6.28318 / uPeriod; }
vec2 slope(vec2 p0, float t) {
  vec2 p = p0 + 0.3 * vec2(sin(p0.x * qk(0.6) + p0.y * 0.9 + t * 0.07), sin(p0.y * 1.3 + p0.x * qk(0.5) - t * 0.06)) + vec2(t * 0.05, 0.0);
  vec2 g = vec2(0.0);
  vec2 k1 = vec2(qk(1.9), 0.9 * 1.1); g += k1 * 0.45 * cos(dot(k1, p) + t * 0.55);
  vec2 k2 = vec2(qk(0.9), 1.9 * 1.2); g += k2 * 0.38 * cos(dot(k2, p) - t * 0.45 + 1.3);
  vec2 k3 = vec2(qk(3.1), -2.2); g += k3 * 0.2 * cos(dot(k3, p) + t * 0.9 + 2.1);
  vec2 k4 = vec2(qk(4.3), -3.4); g += k4 * 0.12 * cos(dot(k4, p) - t * 0.8 + 4.2);
  vec2 k5 = vec2(qk(5.6), 2.9); g += k5 * 0.1 * uAgit * uAgitScale * cos(dot(k5, p) + t * 2.1);
  vec2 k6 = vec2(qk(2.4), 6.1); g += k6 * 0.09 * uAgit * uAgitScale * cos(dot(k6, p) - t * 1.9 + 0.7);
  vec2 d = p0 - uViewer; float r = length(d) + 0.001;
  g += (d / r) * (cos(r * 7.5 - t * 2.4) * 0.9 + cos(r * 4.0 - t * 1.6) * 0.5) * exp(-r * 0.5) * (uWalk + 0.5 * uAgit) * uAgitScale * 1.5;
  return g * 0.5;
}
void main() {
  float m = smoothstep(-uSoft, uSoft, (vS - uSB) * uDir);
  vec2 g = slope(vec2(vS, vD), uWaterT) * uRipple;
  // near-clean mirror at rest; walking stirs it (uAgit) and it settles back
  float k = 0.05 * (0.35 + 1.7 * uAgit);
  vec2 rightV = vRight; vec2 fwdV = vec2(rightV.y, -rightV.x);
  vec2 gw = fwdV * g.x + rightV * g.y;
  vec3 N = normalize(vec3(-gw.x * k * 4.0, 1.0, -gw.y * k * 4.0));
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
  // the mirror reflects the deep sky along the mirrored view direction (it is infinitely far, like the walls show it)
  vec3 mirror = skyColor(R, m) * 0.55;                         // toned down: the floor stays obsidian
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
