// Flow shader for corridor walls, ceiling and floor.
// Adapted from the homepage omma-v3 idea (fbm domain warp + slow advection) but fully procedural:
// colours come from two wing palettes that crossfade across the junction between wings.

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
  vWorld = wp.xyz;
  vP = uv;
  vS = aS;
  vKind = aKind;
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
uniform float uHalf;
uniform float uHeight;
uniform float uSB;
uniform float uDir;
uniform float uSoft;
uniform vec3 uA[5];
uniform vec3 uB[5];
uniform vec3 uFog;
uniform vec2 uFogRange;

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
vec3 ramp(float k, vec3 c0, vec3 c1, vec3 c2, vec3 c3, vec3 c4) {
  vec3 c = mix(c0, c1, smoothstep(0.0, 0.25, k));
  c = mix(c, c2, smoothstep(0.25, 0.5, k));
  c = mix(c, c3, smoothstep(0.5, 0.75, k));
  return mix(c, c4, smoothstep(0.75, 1.0, k));
}
void main() {
  float m = smoothstep(-uSoft, uSoft, (vS - uSB) * uDir);
  vec3 c0 = mix(uA[0], uB[0], m); vec3 c1 = mix(uA[1], uB[1], m); vec3 c2 = mix(uA[2], uB[2], m);
  vec3 c3 = mix(uA[3], uB[3], m); vec3 c4 = mix(uA[4], uB[4], m);

  vec2 p = vP * 0.3 + vec2(0.0, vKind * 7.3);
  float t = uTime * uFlow;
  vec2 q = vec2(fbm(p + vec2(0.0, t * 0.35)), fbm(p + vec2(5.2, 1.3) - vec2(t * 0.3, 0.0)));
  float n = fbm(p + 2.2 * q + vec2(t * 0.2, 0.0));
  float k = smoothstep(0.2, 0.8, n * 0.72 + q.x * 0.42);
  vec3 col = ramp(k, c0, c1, c2, c3, c4);
  col += 0.018 * sin(n * 38.0 + t); // faint silk streaks

  float y = vWorld.y;
  float tone = 0.9;
  if (vKind > 0.5 && vKind < 1.5) {            // ceiling
    float d = abs(vP.y) / uHalf;
    float strip = smoothstep(0.34, 0.0, d);
    col = mix(col, vec3(1.0, 0.93, 0.78), strip * 0.3);
    tone = 0.5 + strip * 0.3;
    tone *= mix(1.0, 0.55, smoothstep(0.55, 1.0, d));
  } else if (vKind > 1.5 && vKind < 2.5) {     // floor
    float d = abs(vP.y) / uHalf;
    tone = mix(0.66, 0.36, d);
    col = mix(col, vec3(0.95, 0.88, 0.74), (1.0 - d) * 0.07);
  } else {                                     // walls and end caps
    float lo = smoothstep(0.0, 0.9, y);
    float hi = 1.0 - smoothstep(uHeight - 1.1, uHeight, y) * 0.55;
    tone = 0.9 * mix(0.55, 1.0, lo) * hi;
    col = mix(col, vec3(0.1, 0.085, 0.075), (1.0 - smoothstep(0.1, 0.16, y)) * 0.8); // skirting
  }
  col *= tone;
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(l), col, 0.88);
  float f = smoothstep(uFogRange.x, uFogRange.y, vView);
  col = mix(col, uFog, f);
  gl_FragColor = vec4(col, 1.0);
}
`;
