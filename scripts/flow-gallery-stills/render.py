"""Offline stills of the Flow Gallery sky, walls, ceiling and floor: no browser.

Compiles the exact GLSL from components/flow-gallery/shaders.ts (via dump-shaders.mjs) with a headless
OpenGL context (moderngl + EGL, e.g. Mesa llvmpipe), wraps it in the same prefix three.js adds for a
WebGL2 ShaderMaterial, and renders a straight stretch of the hall: glass walls + ceiling, the water floor
with its procedural mirror, and stand-in paintings (dark vignette, warm halo, frame, a mock canvas).

Setup:  pip install moderngl numpy pillow
Run:    python3 scripts/flow-gallery-stills/render.py [out_dir]      (default /home/claude/flowg-stills)
Tuning: the uniform defaults below mirror components/flow-gallery/tuning.ts and engine.ts; keep them in step.
"""
import json
import math
import os
import subprocess
import sys

import moderngl
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
OUT = sys.argv[1] if len(sys.argv) > 1 else "/home/claude/flowg-stills"

# ---- tuning mirror (components/flow-gallery/tuning.ts) ------------------------------------------
TUNING = {
    "SKY_RING_COUNT": 3, "SKY_RING_SCALE": 1.0, "SKY_SATURATION": 1.25, "SKY_BRIGHTNESS": 1.0,
    "NEBULA_AMOUNT": 0.8, "STAR_DENSITY": 0.3, "GLASS_EDGE": 1.0, "WARP_ON_WALK": 0.8, "WATERCOLOR_GRAIN": 0.4,
    "WATER_RIPPLE_STRENGTH": 1.0, "WATER_AGITATION": 1.0, "FLOOR_DARKNESS": 0.96, "FLOOR_REFLECTION": 1.0,
}
for kv in os.environ.get("FLOWG_TUNING", "").split(","):  # e.g. FLOWG_TUNING=SKY_BRIGHTNESS=1.2,NEBULA_AMOUNT=0.6
    if "=" in kv:
        k, v = kv.split("="); TUNING[k.strip()] = float(v)

HW, H, EYE, HANG_Y = 2.3, 4.0, 1.62, 1.6   # lib/flow-gallery/layout.ts CORRIDOR
LOOP = 70.0                                # a typical loop length
FOG = (0x0B / 255, 0x0A / 255, 0x0C / 255)
FOG_RANGE = (7.0, 30.0)
LENGTH = 160.0


def tame(rgb):  # lib/flow-gallery/palette.ts tame(): wing palettes arrive desaturated and lightness-compressed
    import colorsys
    h, l, s = colorsys.rgb_to_hls(*rgb)
    return colorsys.hls_to_rgb(h, 0.2 + min(1, max(0, l)) * 0.5, min(1, s * 0.74))


PALETTES = {
    # a fluid-art wing (blues, coral, gold), sorted dark -> light as blendPalettes() does
    "fluid": sorted([tame(c) for c in [(0.08, 0.1, 0.25), (0.15, 0.35, 0.75), (0.1, 0.5, 0.55), (0.9, 0.4, 0.3), (0.95, 0.78, 0.4)]], key=lambda c: sum(c)),
    # lib/flow-gallery/palette.ts DEFAULT_PALETTE (before any painting has loaded)
    "default": [(0.1, 0.16, 0.17), (0.22, 0.34, 0.34), (0.42, 0.52, 0.48), (0.68, 0.6, 0.46), (0.8, 0.74, 0.62)],
}

VPRE = """#version 330
#define attribute in
#define varying out
#define texture2D texture
uniform mat4 modelMatrix; uniform mat4 modelViewMatrix; uniform mat4 projectionMatrix; uniform mat4 viewMatrix; uniform vec3 cameraPosition;
in vec3 position; in vec2 uv;
"""
FPRE = """#version 330
#define varying in
#define texture2D texture
#define gl_FragColor pc_fragColor
out highp vec4 pc_fragColor;
uniform mat4 viewMatrix; uniform vec3 cameraPosition;
"""

PAINT_V = """#version 330
uniform mat4 mvp; uniform mat4 mv; in vec3 position; in vec2 uv; out vec2 vUv; out float vView;
void main() { vUv = uv; vView = -(mv * vec4(position, 1.0)).z; gl_Position = mvp * vec4(position, 1.0); }
"""
PAINT_F = """#version 330
in vec2 vUv; in float vView; out vec4 o; uniform int kind; uniform sampler2D tex; uniform vec3 uFog; uniform vec2 uFogRange; uniform float opacity;
void main() {
  float f = smoothstep(uFogRange.x, uFogRange.y, vView);
  float r = length(vUv - 0.5) * 2.0;
  if (kind == 0) { float a = r < 0.6 ? mix(0.94, 0.7, r / 0.6) : mix(0.7, 0.0, (r - 0.6) / 0.4); a = r > 1.0 ? 0.0 : a; o = vec4(vec3(4.0, 3.0, 5.0) / 255.0, a); }
  else if (kind == 1) { float a = r < 0.45 ? mix(0.85, 0.32, r / 0.45) : mix(0.32, 0.0, clamp((r - 0.45) / 0.55, 0.0, 1.0)); o = vec4(vec3(1.0, 0.886, 0.69) * a * opacity, 1.0); }
  else if (kind == 2) { o = vec4(mix(vec3(0.169, 0.129, 0.094), uFog, f), 1.0); }
  else { o = vec4(mix(texture(tex, vUv).rgb, uFog, f), 1.0); }
}
"""


PANO_V = """#version 330
in vec2 p; out vec2 vq; void main() { vq = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }
"""
PANO_F = """
in vec2 vq;
void main() {
  float yaw = (vq.x - 0.5) * 6.28318; float pitch = mix(-0.52, 1.5708, vq.y);
  vec3 d = vec3(sin(yaw) * cos(pitch), sin(pitch), -cos(yaw) * cos(pitch));
  gl_FragColor = vec4(skyColor(d, 0.0), 1.0);
}
"""


def perspective(fov, aspect, near, far):
    f = 1 / math.tan(math.radians(fov) / 2)
    return np.array([[f / aspect, 0, 0, 0], [0, f, 0, 0], [0, 0, (far + near) / (near - far), 2 * far * near / (near - far)], [0, 0, -1, 0]], "f4")


def look_at(eye, target, up=(0, 1, 0)):
    eye = np.array(eye, "f4"); z = eye - np.array(target, "f4"); z /= np.linalg.norm(z)
    x = np.cross(up, z); x /= np.linalg.norm(x); y = np.cross(z, x)
    m = np.identity(4, "f4"); m[0, :3], m[1, :3], m[2, :3] = x, y, z; m[:3, 3] = -m[:3, :3] @ eye
    return m


def gl(m):
    return np.ascontiguousarray(m.T).astype("f4").tobytes()


def mock_painting(seed, size=256):
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:size, 0:size] / size
    f = np.zeros((size, size, 3))
    cols = rng.choice([(0.85, 0.35, 0.28), (0.18, 0.4, 0.8), (0.95, 0.78, 0.4), (0.1, 0.55, 0.6), (0.9, 0.9, 0.85), (0.35, 0.15, 0.4)], 4, replace=False)
    w = np.zeros((size, size))
    for i, c in enumerate(cols):
        a, b, p = rng.uniform(2, 7), rng.uniform(2, 7), rng.uniform(0, 6)
        field = 0.5 + 0.5 * np.sin(a * x * 6 + np.sin(b * y * 6 + p) * 2 + i)
        f += field[..., None] ** 3 * np.array(c); w += field ** 3
    return (np.clip(f / (w[..., None] + 1e-3), 0, 1) * 255).astype("u1")


class Scene:
    def __init__(self):
        self.ctx = moderngl.create_standalone_context(backend="egl")
        sh = json.loads(subprocess.check_output(["node", os.path.join(HERE, "dump-shaders.mjs")], cwd=ROOT, stderr=subprocess.DEVNULL))
        self.surf = self.ctx.program(vertex_shader=VPRE + sh["SURFACE_VERTEX"], fragment_shader=FPRE + sh["SURFACE_FRAGMENT"])
        self.water = self.ctx.program(vertex_shader=VPRE + sh["WATER_VERTEX"], fragment_shader=FPRE + sh["WATER_FRAGMENT"])
        self.paint = self.ctx.program(vertex_shader=PAINT_V, fragment_shader=PAINT_F)
        # equirectangular panorama of the bare sky (yaw 360 x pitch -30..90), to judge every heading at once
        self.pano = self.ctx.program(vertex_shader=PANO_V, fragment_shader=FPRE + "precision highp float;\n" + sh["SKY"] + PANO_F)
        self.pano_vao = self.ctx.vertex_array(self.pano, [(self.ctx.buffer(np.array([-1, -1, 3, -1, -1, 3], "f4").tobytes()), "2f", "p")])
        self.heading = None
        self.hangings = []
        for i in range(36):
            aspect = [0.8, 1.25, 0.7, 1.0, 1.4][i % 5]
            h = 1.45; w = min(2.1, h * aspect); h = w / aspect
            img = mock_painting(i)
            tex = self.ctx.texture((img.shape[1], img.shape[0]), 3, img.tobytes()); tex.build_mipmaps()
            self.hangings.append({"s": 3.6 + 3.9 * i, "side": 1 if i % 2 == 0 else -1, "w": w, "h": h, "tex": tex})
        quad = np.array([[-.5, -.5, 0, 0, 0], [.5, -.5, 0, 1, 0], [.5, .5, 0, 1, 1], [-.5, .5, 0, 0, 1]], "f4")
        self.quad = self.ctx.vertex_array(self.paint, [(self.ctx.buffer(quad.tobytes()), "3f 2f", "position", "uv")], self.ctx.buffer(np.array([0, 1, 2, 0, 2, 3], "i4").tobytes()))

    def _geometry(self, heading):
        # a straight hall with layout heading h (right = (cos h, sin h), forward = (sin h, -cos h) in xz). The real hall
        # alternates 90deg bends, so its headings are h = 0 (-z) and h = 90deg (+x).
        self.heading = heading
        ch, sh_ = math.cos(heading), math.sin(heading)
        def W(a, y, sv):  # lateral a, height y, arclength sv -> world
            return (a * ch + sv * sh_, y, a * sh_ - sv * ch)
        pos, uv, s, kind, idx = [], [], [], [], []
        n = int(LENGTH / 2)
        for i in range(n + 1):
            sv = i * 2.0; b = len(s)
            for (x, y, u, v, k) in [(-HW, 0, sv, 0, 0), (-HW, H, sv, H, 0), (HW, 0, sv, 0, 0), (HW, H, sv, H, 0), (-HW, H, sv, -HW, 1), (HW, H, sv, HW, 1)]:
                pos.append(W(x, y, sv)); uv.append((u, v)); s.append(sv); kind.append(k)
            if i:
                p = b - 6
                for a, c in [(0, 1), (2, 3), (4, 5)]:
                    idx += [p + a, p + c, b + c, p + a, b + c, b + a]
        b = len(s); se = n * 2.0
        for (x, y) in [(-HW, 0), (HW, 0), (HW, H), (-HW, H)]:
            pos.append(W(x, y, se)); uv.append((se, y)); s.append(se); kind.append(0)
        idx += [b, b + 1, b + 2, b, b + 2, b + 3]
        self.surf_vao = self._vao(self.surf, {"position": pos, "uv": uv, "aS": s, "aKind": kind}, idx)
        fpos, fS, fD, fR, fidx = [], [], [], [], []
        for i in range(n + 1):
            sv = i * 2.0; b = len(fS)
            for a in (-HW, HW):
                x, _, z = W(a, 0, sv); fpos.append((x, -z, 0))
            fS += [sv, sv]; fD += [-HW, HW]; fR += [(ch, sh_), (ch, sh_)]
            if i:
                fidx += [b - 2, b - 1, b + 1, b - 2, b + 1, b]
        self.floor_vao = self._vao(self.water, {"position": fpos, "aS": fS, "aD": fD, "aRight": fR}, fidx)
    def _vao(self, prog, attrs, idx):
        bufs = []
        for name, data in attrs.items():
            if name not in prog:
                continue
            a = np.array(data, "f4"); comps = 1 if a.ndim == 1 else a.shape[1]
            bufs.append((self.ctx.buffer(a.tobytes()), f"{comps}f", name))
        return self.ctx.vertex_array(prog, bufs, self.ctx.buffer(np.array(idx, "i4").tobytes()))

    def render_pano(self, path, w=1600, h=560, t=40.0, palette="fluid", s_cam=9.0):
        T = TUNING; pal = PALETTES[palette]
        u = {"uTime": t, "uFlow": 1.0, "uSB": 1e4, "uDir": 1.0, "uSoft": 3.4, "uA": pal, "uB": pal,
             "uRingN": T["SKY_RING_COUNT"], "uRingScale": T["SKY_RING_SCALE"], "uSat": T["SKY_SATURATION"], "uBright": T["SKY_BRIGHTNESS"],
             "uNebula": T["NEBULA_AMOUNT"], "uNebOct": 5.0, "uStars": T["STAR_DENSITY"], "uStri": 3.0, "uGrain": T["WATERCOLOR_GRAIN"],
             "uWarp": 0.0, "uWarpT": 0.0, "uFwd": (0.0, 0.0, -1.0), "uPar": 2 * math.pi * (s_cam % LOOP) / LOOP}
        for k, v in u.items():
            self._set(self.pano, k, v)
        fbo = self.ctx.simple_framebuffer((w, h)); fbo.use(); self.ctx.viewport = (0, 0, w, h); self.ctx.disable(moderngl.DEPTH_TEST)
        self.pano_vao.render(moderngl.TRIANGLES, vertices=3)
        Image.frombytes("RGB", (w, h), fbo.read(components=3)).transpose(Image.FLIP_TOP_BOTTOM).save(path); fbo.release()
        print("wrote", path)

    @staticmethod
    def _set(prog, name, value):
        if name in prog:
            if isinstance(value, bytes):
                prog[name].write(value)
            else:
                prog[name].value = value

    def render(self, path, w, h, s_cam, pitch=0.0, yaw=0.0, walk=0.0, t=40.0, palette="fluid", fov=None, heading=0.0, quality="desktop"):
        T = TUNING
        if self.heading != heading:
            self._geometry(heading)
        ch, sh_ = math.cos(heading), math.sin(heading)
        fov = fov or (78 if w < h else 58)
        eye = (s_cam * sh_, EYE, -s_cam * ch)
        yw = heading + yaw
        d = (math.sin(yw) * math.cos(pitch), math.sin(pitch), -math.cos(yw) * math.cos(pitch))
        view = look_at(eye, (eye[0] + d[0] * 3.4, eye[1] + d[1] * 3.4, eye[2] + d[2] * 3.4))
        proj = perspective(fov, w / h, 0.08, 200)
        pal = PALETTES[palette]
        uniforms = {
            "modelMatrix": gl(np.identity(4, "f4")), "viewMatrix": gl(view), "projectionMatrix": gl(proj), "modelViewMatrix": gl(view),
            "cameraPosition": eye,
            "uTime": t, "uFlow": 1.0, "uSB": 1e4, "uDir": 1.0, "uSoft": 3.4, "uA": pal, "uB": pal,
            "uRingN": T["SKY_RING_COUNT"], "uRingScale": T["SKY_RING_SCALE"], "uSat": T["SKY_SATURATION"], "uBright": T["SKY_BRIGHTNESS"],
            "uNebula": T["NEBULA_AMOUNT"], "uNebOct": {"desktop": 5.0, "mobile": 4.0, "low": 3.0}[quality], "uStars": T["STAR_DENSITY"],
            "uStri": {"desktop": 3.0, "mobile": 2.0, "low": 1.0}[quality], "uGrain": T["WATERCOLOR_GRAIN"],
            "uWarp": walk * T["WARP_ON_WALK"], "uWarpT": t * 0.7, "uFwd": (sh_, 0.0, -ch), "uPar": 2 * math.pi * (s_cam % LOOP) / LOOP,
            "uHalf": HW, "uHeight": H, "uGlass": T["GLASS_EDGE"], "uPanel": LOOP / round(LOOP / 3.9), "uFog": FOG, "uFogRange": FOG_RANGE,
            "uRipple": T["WATER_RIPPLE_STRENGTH"], "uReflect": T["FLOOR_REFLECTION"], "uDark": T["FLOOR_DARKNESS"], "uWalk": walk, "uWaterT": t,
            "uAgit": walk, "uAgitScale": T["WATER_AGITATION"], "uViewer": (s_cam, 0.0), "uPeriod": LOOP,
        }
        # floor mirror: the four nearest paintings
        near = sorted(self.hangings, key=lambda hg: abs(hg["s"] - s_cam))[:4]
        pcs, pss = [], []
        for k, hg in enumerate(near):
            a = hg["side"] * (HW - 0.07)
            pcs.append((a * ch + hg["s"] * sh_, a * sh_ - hg["s"] * ch, -hg["side"] * ch, -hg["side"] * sh_)); pss.append((hg["w"], hg["h"], 1.0))
            hg["tex"].use(location=k)
        uniforms.update({"uPC": pcs, "uPS": pss, "uPHas": [2.0] * 4, "uGlowCol": [(1, 0.85, 0.6)] * 4, "uPT0": 0, "uPT1": 1, "uPT2": 2, "uPT3": 3})
        for prog in (self.surf, self.water):
            for k, v in uniforms.items():
                self._set(prog, k, v)
        self._set(self.water, "uStri", 1.0)  # engine: the mirror draws rings with one striation octave
        fbo = self.ctx.framebuffer(color_attachments=[self.ctx.renderbuffer((w, h), 4, samples=4)], depth_attachment=self.ctx.depth_renderbuffer((w, h), samples=4))
        fbo.use(); self.ctx.viewport = (0, 0, w, h)
        self.ctx.clear(*FOG, 1.0); self.ctx.enable(moderngl.DEPTH_TEST); self.ctx.disable(moderngl.CULL_FACE)
        self.surf_vao.render()
        fm = np.array([[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1]], "f4")  # rotation -90deg about X
        self._set(self.water, "modelMatrix", gl(fm)); self._set(self.water, "modelViewMatrix", gl(view @ fm))
        self.floor_vao.render()
        # stand-in paintings, back to front: shade, halo (additive), frame, art
        self.ctx.enable(moderngl.BLEND)
        self.paint["uFog"].value = FOG; self.paint["uFogRange"].value = FOG_RANGE
        for hg in sorted(self.hangings, key=lambda hg: -abs(hg["s"] - s_cam)):
            if hg["s"] < s_cam - 4 or hg["s"] > s_cam + 60:
                continue
            prox = 1 - min(1, max(0, (abs(hg["s"] - s_cam) - 1.2) / 5.3))
            for kind, inset, sx, sy in [(0, 0.006, hg["w"] * 2.7 + 1.6, hg["h"] * 2.7 + 1.6), (1, 0.012, hg["w"] * 2.1 + 0.9, hg["h"] * 2.1 + 0.9), (2, 0.036, hg["w"] + 0.12, hg["h"] + 0.12), (3, 0.074, hg["w"], hg["h"])]:
                a = hg["side"] * (HW - inset)
                ry = -hg["side"] * math.pi / 2 - heading
                m = np.identity(4, "f4")
                m[:3, :3] = np.array([[math.cos(ry), 0, math.sin(ry)], [0, 1, 0], [-math.sin(ry), 0, math.cos(ry)]], "f4") @ np.diag([sx, sy, 1]).astype("f4")
                m[:3, 3] = (a * ch + hg["s"] * sh_, HANG_Y, a * sh_ - hg["s"] * ch)
                self.paint["mvp"].write(gl(proj @ view @ m)); self.paint["mv"].write(gl(view @ m))
                self.paint["kind"].value = kind; self.paint["opacity"].value = 0.26 + 0.5 * prox
                if kind == 1:
                    self.ctx.blend_func = moderngl.ONE, moderngl.ONE
                else:
                    self.ctx.blend_func = moderngl.SRC_ALPHA, moderngl.ONE_MINUS_SRC_ALPHA
                if kind == 3:
                    hg["tex"].use(location=0); self.paint["tex"].value = 0
                self.ctx.depth_mask = kind >= 2
                self.quad.render()
        self.ctx.depth_mask = True; self.ctx.disable(moderngl.BLEND)
        out = self.ctx.framebuffer(color_attachments=[self.ctx.renderbuffer((w, h), 4)])
        self.ctx.copy_framebuffer(out, fbo)
        img = Image.frombytes("RGBA", (w, h), out.read(components=4)).transpose(Image.FLIP_TOP_BOTTOM).convert("RGB")
        img.save(path)
        fbo.release(); out.release()
        print("wrote", path)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    sc = Scene()
    only = os.environ.get("FLOWG_ONLY", "")
    shots = {
        "1-corridor-rest": dict(w=1280, h=720, s_cam=9.0),
        "2-ceiling-up": dict(w=1280, h=720, s_cam=9.0, pitch=math.radians(62)),
        "3-walking-warp": dict(w=1280, h=720, s_cam=9.0, walk=1.0),
        "4-phone-portrait": dict(w=720, h=1280, s_cam=9.0, quality="mobile"),
        "5-corridor-after-bend": dict(w=1280, h=720, s_cam=33.0, heading=math.pi / 2),
        "6-default-palette": dict(w=1280, h=720, s_cam=21.0, heading=math.pi / 2, palette="default"),
        "7-focus-left-wall": dict(w=1280, h=720, s_cam=12.0, yaw=math.radians(-80)),
        "8-low-power": dict(w=1280, h=720, s_cam=33.0, heading=math.pi / 2, quality="low"),
    }
    if not only or only == "pano":
        sc.render_pano(os.path.join(OUT, "0-panorama-debug.png"))
    for name, kw in shots.items():
        if only and not name.startswith(only):
            continue
        sc.render(os.path.join(OUT, name + ".png"), **kw)
