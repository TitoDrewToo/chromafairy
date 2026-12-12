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


// ---- shared form field: walls, ceiling and the floor's procedural mirror all call wallColor() -------
// The hall is divided into cells along its (looping) length. Each cell has its own random seed and holds a few
// distinct FORMS: curling ring forms (Saturn-ring arcs, U and S bends, striated, crisp-edged, bright cores),
// bokeh / warp bursts that bloom and fade, painterly nebula washes with grain, and shooting-star streaks.
// Forms live in cell-local coordinates, so the pattern is periodic over the loop and the seam never pops.
const FORMS = /* glsl */ `
uniform float uTime;
uniform float uFlow;
uniform float uSB;
uniform float uDir;
uniform float uSoft;
uniform float uStars;
uniform float uStreak;
uniform float uStreakSpeed;
uniform float uWarp;
uniform float uCells;
uniform float uCellLen;
uniform float uFormN;
uniform float uFormScale;
uniform float uDensity;
uniform float uCurl;
uniform float uBurstRate;
uniform float uBurstK;
uniform float uWash;
uniform float uWashDetail;
uniform float uShoot;
uniform float uGrain;
uniform float uSeam;
uniform vec3 uA[5];
uniform vec3 uB[5];
vec3 gP0; vec3 gP1; vec3 gP2; vec3 gP3; vec3 gP4;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 hash2(vec2 p) { return vec2(hash(p), hash(p + 17.31)); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
mat2 rot(float a) { float c = cos(a); float s = sin(a); return mat2(c, -s, s, c); }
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
vec3 prism(float h) { return 0.5 + 0.5 * cos(6.28318 * (h + vec3(0.0, 0.33, 0.67))); }
float starLayer(vec2 p, float scale, float t, float density) {
  vec2 g = p * scale; vec2 id = floor(g); vec2 f = fract(g) - 0.5;
  float h = hash(id);
  if (h < 1.0 - density) return 0.0;
  vec2 off = (vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5) * 0.6;
  float size = 0.02 + 0.04 * hash(id + 11.3);
  return (1.0 - smoothstep(0.0, size, length(f - off))) * (0.6 + 0.4 * sin(t * (0.8 + 2.4 * hash(id + 5.0)) + h * 80.0));
}

// curling ring form: concentric bands of an ellipse that is twisted and warped so it bends into U / S shapes
vec3 ringForm(vec2 p, float cx, float id, float span, float t) {
  float sc = uFormScale * span * 0.15;
  vec2 c = vec2(cx, span * (0.1 + 0.8 * hash(vec2(id, 3.3))));
  vec2 d = p - c;
  float ecc = 1.3 + 1.2 * hash(vec2(id, 7.7));
  float r0 = sc * (0.5 + 1.0 * hash(vec2(id, 9.1)));
  float th = sc * (0.35 + 0.7 * hash(vec2(id, 1.9)));
  float rout = r0 + th * 4.2;
  float bound = rout * ecc * 1.5 + sc;
  if (dot(d, d) > bound * bound) return vec3(0.0);
  float life = smoothstep(-0.25, 0.55, sin(t * 0.03 + hash(vec2(id, 2.7)) * 6.28318));
  if (life <= 0.001) return vec3(0.0);
  float tt = t * 0.025;
  vec2 q = rot(hash(vec2(id, 5.5)) * 6.28318) * d;
  q.x /= ecc;
  float r = length(q);
  float curl = uCurl * (0.75 + 0.25 * sin(tt * 2.0 + id * 6.0));
  float twist = curl * (2.4 * (noise(vec2(r / sc * 0.8, id * 3.1 + tt)) - 0.5) + 0.7 * sin(r / sc * 1.3 + id));
  q = rot(twist) * q;
  q += curl * 0.45 * sc * (vec2(noise(q / sc * 0.9 + id + tt), noise(q / sc * 0.9 + id + 7.0 - tt)) - 0.5) * 2.0;
  r = length(q);
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float st = r0 + fi * th * 1.7;
    float wd = th * (1.0 - 0.28 * fi);
    float dd = (r - st) / wd;
    float inside = smoothstep(0.0, 0.025, dd) * (1.0 - smoothstep(0.975, 1.0, dd));   // crisp edges
    if (inside <= 0.0) continue;
    float stri = 0.5 + 0.5 * sin(dd * 62.0 + noise(vec2(dd * 6.0, id + fi)) * 5.0);
    stri = mix(1.0, 0.3 + 0.7 * stri * stri, 0.7);                                      // fine striations
    float cd = (dd - 0.5) * 2.0;
    float core = exp(-cd * cd * 2.5);
    float k = 0.5 + 0.5 * sin(dd * 2.0 + id * 3.0 + fi * 1.7 + t * 0.02);
    vec3 col = mix(ramp(k) * 1.8 + 0.04, prism(k * 0.7 + id * 0.13 + fi * 0.2), 0.4);
    col = mix(col, vec3(1.0, 0.96, 0.9), core * core * 0.7);                            // white-hot core
    col += col * smoothstep(0.7, 1.0, dd) * 0.45;
    acc += col * inside * stri * (0.45 + 0.7 * core) * (1.0 - 0.18 * fi);
  }
  return acc * life;
}

// bokeh / warp burst: soft colour clusters with a blurred particle spray from a hidden centre; blooms and fades
vec3 burst(vec2 p, float cx, float id, float span, float t, float boost) {
  vec2 c = vec2(cx, span * (0.2 + 0.6 * hash(vec2(id, 2.2))));
  vec2 d = p - c;
  float r = length(d);
  if (r > 3.4) return vec3(0.0);
  float life = fract(t * uBurstRate / 16.0 + hash(vec2(id, 4.4)));
  float e = sin(3.14159 * life); e *= e;
  e = (e + boost) * (1.0 + 1.4 * uWarp);
  float th = atan(d.y, d.x);
  vec3 acc = vec3(0.0);
  for (int j = 0; j < 3; j++) {
    float fj = float(j);
    vec2 off = (hash2(vec2(id, fj + 10.0)) - 0.5) * 1.3;
    float rad = 0.28 + 0.3 * hash(vec2(id, fj + 20.0));
    float dj = length(d - off);
    float disc = (1.0 - smoothstep(rad * 0.55, rad, dj)) * 0.5 + exp(-dj * dj / (rad * rad) * 1.5) * 0.6;
    acc += mix(ramp(hash(vec2(id, fj + 30.0))) * 1.6, prism(hash(vec2(id, fj)) + t * 0.01), 0.5) * disc;
  }
  float rays = pow(noise(vec2(th * 9.0 + id * 13.0, life * 2.0)), 4.0) * 2.2 + pow(noise(vec2(th * 26.0 + id * 5.0, 1.0)), 6.0) * 2.0;
  acc += rays * exp(-r * 0.9) * smoothstep(0.1, 0.5, r) * mix(ramp(0.7) * 1.6, prism(id), 0.5);
  vec2 pp = vec2(th * 14.0, r * 7.0 - life * 6.0);
  vec2 cell = floor(pp);
  acc += step(0.93, hash(cell + id * 17.0)) * (1.0 - smoothstep(0.0, 0.35, length(fract(pp) - 0.5))) * exp(-r * 0.7) * vec3(1.0, 0.95, 0.85) * 1.5;
  return acc * e * uBurstK * (1.0 - smoothstep(2.4, 3.4, r)) * 0.6;
}

// painterly nebula wash: watercolour cloud with pooled-pigment rim
vec3 wash(vec2 p, float cx, float id, float span, float t) {
  vec2 c = vec2(cx, span * (0.25 + 0.5 * hash(vec2(id, 8.8))));
  vec2 d = p - c;
  float R = 3.4 * uFormScale;
  float fall = 1.0 - smoothstep(0.3 * R, R, length(d * vec2(0.8, 1.0)));
  if (fall <= 0.0) return vec3(0.0);
  vec2 q = d * 0.5 + id * 9.1;
  float n = noise(q + t * 0.01) * (uWashDetail > 0.5 ? 0.65 : 0.85) + (uWashDetail > 0.5 ? noise(q * 2.3 - t * 0.012) * 0.35 : 0.0);
  float mass = smoothstep(0.35, 0.8, n) * fall;
  float rim = (smoothstep(0.5, 0.58, n) - smoothstep(0.58, 0.75, n)) * fall;
  float k = 0.2 + 0.7 * noise(q * 0.7 + 3.0);
  vec3 col = mix(ramp(k) * 1.5, prism(k + id), 0.3);
  return col * (mass * 0.5 + rim * 0.35) * uWash;
}

// thin shooting-star streak crossing diagonally
vec3 shooter(vec2 p, float id, float span, float t) {
  if (hash(vec2(id, 6.1)) > uShoot) return vec3(0.0);
  vec2 s0 = vec2(uCellLen * hash(vec2(id, 1.7)), span * (0.45 + 0.5 * hash(vec2(id, 2.9))));
  float a = -0.35 - 0.5 * hash(vec2(id, 3.9));
  vec2 dir = vec2(cos(a), sin(a));
  float ph = fract(t * 0.07 + hash(vec2(id, 4.1)));
  vec2 d = p - (s0 + dir * ph * 6.0);
  float along = dot(d, dir);
  float across = dot(d, vec2(-dir.y, dir.x));
  float tail = along <= 0.0 ? smoothstep(-2.4, 0.0, along) : exp(-along * 25.0);
  float env = sin(3.14159 * ph);
  float head = exp(-dot(d, d) * 70.0);
  return (exp(-across * across * 1400.0) * tail * 0.9 + head * 1.4) * env * mix(vec3(1.0, 0.96, 0.9), ramp(0.8), 0.4);
}

// u runs along the (looping) corridor, v across the surface (0..span); seed separates walls from ceiling
vec3 wallColor(float u, float v, float span, float seed, float m, float t) {
  gP0 = mix(uA[0], uB[0], m); gP1 = mix(uA[1], uB[1], m); gP2 = mix(uA[2], uB[2], m); gP3 = mix(uA[3], uB[3], m); gP4 = mix(uA[4], uB[4], m);
  float c = floor(u / uCellLen);
  float x = u - c * uCellLen;
  float stretch = 1.0 + uWarp * 1.6;
  vec3 acc = vec3(0.0);
  for (int di = -1; di <= 1; di++) {
    float fd = float(di);
    float idx = c + fd; idx -= uCells * floor(idx / uCells);          // wrap around the loop
    float cid = hash(vec2(idx, seed * 7.0 + 1.0)) * 100.0 + seed * 50.0;
    float xl = x - fd * uCellLen;                                      // position relative to that cell's start
    for (int k = 0; k < 3; k++) {
      if (float(k) >= uFormN) break;
      float id = cid + float(k) * 3.17;
      if (hash(vec2(id, 1.1)) < uDensity) {
        float cx = uCellLen * hash(vec2(id, 6.6));
        acc += ringForm(vec2(cx + (xl - cx) / stretch, v), cx, id, span, t);   // forms stretch toward the travel direction
      }
    }
    if (uBurstK > 0.0) {
      for (int k = 0; k < 2; k++) {
        float id = cid + 40.0 + float(k) * 5.3;
        if (hash(vec2(id, 1.3)) < 0.55) acc += burst(vec2(xl, v), uCellLen * hash(vec2(id, 6.1)), id, span, t, 0.0);
      }
      if (idx < 0.5) acc += burst(vec2(xl, v), 0.0, 999.0 + seed, span, t, 0.25 + 1.1 * uSeam);   // seam flourish
    }
    acc += wash(vec2(xl, v), uCellLen * hash(vec2(cid, 8.1)), cid + 60.0, span, t);
    acc += shooter(vec2(xl, v), cid + 70.0, span, t);
  }
  acc *= uStreak;
  vec2 sp = vec2(x, v) + hash(vec2(c, seed)) * 50.0;
  acc += (starLayer(sp, 2.0, t, uStars) + 0.5 * starLayer(sp + 9.0, 5.0, t * 1.3, uStars * 1.3)) * vec3(1.0, 0.95, 0.88) * 0.55;
  acc *= 1.0 + (hash(vec2(x, v) * vec2(53.0, 61.0) + c) - 0.5) * 0.3 * uGrain;      // paper grain
  return 1.0 - exp(-acc * 1.15);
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
${FORMS}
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
${FORMS}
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
  float tt = uTime * uFlow * uStreakSpeed;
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
