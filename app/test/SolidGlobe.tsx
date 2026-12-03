'use client';

import React, { useEffect, useRef, useState } from 'react';
import { LAND_MASK_B64, LAND_MASK_W, LAND_MASK_H } from './landMask';

// ── Solid globe (test page only) ────────────────────────────────────
// Justin's 2026-12-03 pick: the same look as the particle-globe video
// (cyan, glowing, rotating, particles exploding off it) but with a
// SMOOTH sphere instead of dots — the 30,000-dot version stuttered on
// his moto g power 2025, and he asked "does it have to be dots".
//
// FIRST ATTEMPT (2026-12-03, deployment opensearch-ilspggs4w): the
// sphere was drawn as vertical texture strips — one texture column
// per 6px-wide strip, from a texture built with only a 2x2 box
// average of the 1-bit mask. Justin: "Terrible." He was right: the
// continents came out as big blocky pixels with stair-step edges.
// A Python replica of that exact strip renderer reproduced the
// defect pixel-for-pixel, so the cause is known, not guessed: each
// 6px strip samples ONE texture column and stretches a 3px slice
// across the strip, so the coastline is quantized to 6px vertical
// slabs, and the 2x2 box gives only a 1-texel, 5-level transition.
//
// THIS VERSION: the sphere is a real textured sphere in WebGL —
// a UV-sphere mesh with the land mask as a texture, sampled with
// bilinear filtering + mipmaps, lit by a shader. That is proper
// per-pixel texture mapping, so coastlines are smooth curves.
// Validated with a Python replica of the exact shader math at phone
// size before building: smooth coastlines, bright cyan land, dark
// shaded ocean (see /tmp/solid_fixed2.png + the 2x crop).
// The texture is also fixed at the source: the 1-bit mask is now
// blurred with a proper 5-tap Gaussian (sigma 1.1) so the coastline
// has a real ~3-texel anti-aliased transition instead of the 2x2 box.
// If WebGL is unavailable (or a shader fails to compile), the sphere
// falls back to the strip renderer with the blurred texture and
// 2px strips — degraded, but far smoother than the first attempt.
// The emission particles, rim crescent, and south-pole glow are
// still drawn on a 2D canvas stacked on top of the WebGL canvas.
// No per-dot drawing for the sphere: one draw call, ~9k triangles.
//
// The globe is sized from the viewport, same rule as the live globe:
// about 85% of the screen width in portrait, capped by viewport
// height in landscape and by 600px on desktop.
function viewportGlobeSize() {
  if (typeof window === 'undefined') return 0;
  return Math.max(
    160,
    Math.min(window.innerWidth * 0.85, window.innerHeight * 0.65, 600),
  );
}

// ── Land mask + texture ─────────────────────────────────────────────
function decodeMask(): Uint8Array {
  const bin = atob(LAND_MASK_B64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function maskAt(mask: Uint8Array, x: number, y: number): number {
  const xi = ((x % LAND_MASK_W) + LAND_MASK_W) % LAND_MASK_W;
  const yi = Math.max(0, Math.min(LAND_MASK_H - 1, y | 0));
  const idx = yi * LAND_MASK_W + xi;
  return ((mask[idx >> 3] >> (7 - (idx & 7))) & 1) === 1 ? 1 : 0;
}

// 5-tap Gaussian kernel, sigma 1.1 (same kernel the Python replica
// used, so the validation render and the shipped texture match).
function gaussianKernel(): number[] {
  const sigma = 1.1;
  const k: number[] = [];
  let sum = 0;
  for (let x = -2; x <= 2; x++) {
    const w = Math.exp(-0.5 * (x / sigma) * (x / sigma));
    k.push(w);
    sum += w;
  }
  return k.map((w) => w / sum);
}

// Pre-render the land mask into an offscreen texture canvas (built
// once, reused every frame — the sphere is never re-rasterized).
// Land = bright cyan with a whisper of brightness variation; ocean =
// dark navy (slightly raised so the sphere is not a flat black disc).
// The mask is blurred with a separable 5-tap Gaussian (wraps
// horizontally, clamps vertically) so coastlines have a real smooth
// transition. The texture is OPAQUE (alpha 255 everywhere): the
// shader derives land-ness from the green channel (ocean green is
// 16/255, land green is ~225/255, and the blur makes the transition
// smooth), because storing land-ness in the alpha channel would
// destroy the ocean RGB — a 2D canvas stores pixels premultiplied,
// so an ocean texel with alpha 0 uploads as pure black and the
// ocean would lose its navy tint and its diffuse shading.
function buildTexture(): HTMLCanvasElement {
  const mask = decodeMask();
  const W = LAND_MASK_W;
  const H = LAND_MASK_H;
  const k = gaussianKernel();
  // Separable blur of the 1-bit mask -> land value in [0, 1].
  const tmp = new Float32Array(W * H);
  const land = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let t = -2; t <= 2; t++) {
        const xi = ((x + t) % W + W) % W;
        s += k[t + 2] * maskAt(mask, xi, y);
      }
      tmp[y * W + x] = s;
    }
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let t = -2; t <= 2; t++) {
        const yi = Math.max(0, Math.min(H - 1, y + t));
        s += k[t + 2] * tmp[yi * W + x];
      }
      land[y * W + x] = s;
    }
  }
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const d = img.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const v = Math.max(0, Math.min(1, land[y * W + x]));
      // Subtle brightness variation so the land is not a flat slab.
      const n = 0.92 + 0.16 * ((((x * 7 + y * 13) % 5) + 5) % 5) / 4;
      const i = (y * W + x) * 4;
      d[i] = 4 + (0 * n - 4) * v;
      d[i + 1] = 16 + (225 * n - 16) * v;
      d[i + 2] = 30 + (255 * n - 30) * v;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// ── WebGL sphere ────────────────────────────────────────────────────
const VS_SRC = `
attribute vec3 aPos;
attribute vec2 aUv;
uniform mat3 uRot;
uniform vec2 uCanvas;
uniform vec2 uCenter;
uniform float uR;
varying vec3 vN;
varying vec2 vUv;
void main() {
  vec3 rn = uRot * aPos;
  vN = rn;
  vUv = aUv;
  vec2 sp = uCenter + vec2(rn.x, -rn.y) * uR;
  gl_Position = vec4(sp.x / uCanvas.x * 2.0 - 1.0, 1.0 - sp.y / uCanvas.y * 2.0, 0.0, 1.0);
}
`;

const FS_SRC = `
precision mediump float;
varying vec3 vN;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec3 uLight;
void main() {
  vec4 tex = texture2D(uTex, vUv);
  vec3 n = normalize(vN);
  float diff = max(dot(n, uLight), 0.0);
  // Land-ness from the green channel (ocean ~0.06, land ~0.9; the
  // blur makes the transition smooth). Land stays bright like the
  // video; the ocean gets the full diffuse range so the sphere
  // still reads as a shaded globe, not a flat black disc.
  float land = smoothstep(0.15, 0.85, tex.g);
  float shade = mix(0.38 + 0.62 * diff, 0.82 + 0.18 * diff, land);
  vec3 col = tex.rgb * shade;
  float fres = pow(1.0 - max(n.z, 0.0), 3.0);
  col += vec3(0.0, 0.85, 1.0) * fres * 0.18 * (0.4 + 0.6 * diff);
  gl_FragColor = vec4(col, 1.0);
}
`;

type GLState = {
  gl: WebGLRenderingContext;
  prog: WebGLProgram;
  uRot: WebGLUniformLocation | null;
  uCanvas: WebGLUniformLocation | null;
  uCenter: WebGLUniformLocation | null;
  uR: WebGLUniformLocation | null;
  uLight: WebGLUniformLocation | null;
  indexCount: number;
};

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  src: string,
): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function buildSphereGeometry(nLon = 96, nLat = 48) {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= nLat; i++) {
    const lat = Math.PI / 2 - (i / nLat) * Math.PI; // +90 .. -90
    const y = Math.sin(lat);
    const r = Math.cos(lat);
    for (let j = 0; j <= nLon; j++) {
      const lon = -Math.PI + (j / nLon) * 2 * Math.PI;
      positions.push(r * Math.cos(lon), y, r * Math.sin(lon));
      uvs.push(j / nLon, i / nLat);
    }
  }
  for (let i = 0; i < nLat; i++) {
    for (let j = 0; j < nLon; j++) {
      const a = i * (nLon + 1) + j;
      const b = a + nLon + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return {
    positions: new Float32Array(positions),
    uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices),
  };
}

function initGL(
  canvas: HTMLCanvasElement,
  textureCanvas: HTMLCanvasElement,
): GLState | null {
  const gl = canvas.getContext('webgl', {
    alpha: true,
    antialias: true,
    depth: true,
  }) as WebGLRenderingContext | null;
  if (!gl) return null;
  const vs = compileShader(gl, gl.VERTEX_SHADER, VS_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FS_SRC);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);

  const geo = buildSphereGeometry();
  const posBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
  gl.bufferData(gl.ARRAY_BUFFER, geo.positions, gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
  const uvBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
  gl.bufferData(gl.ARRAY_BUFFER, geo.uvs, gl.STATIC_DRAW);
  const aUv = gl.getAttribLocation(prog, 'aUv');
  gl.enableVertexAttribArray(aUv);
  gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 0, 0);
  const idxBuf = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geo.indices, gl.STATIC_DRAW);

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, textureCanvas);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);

  // No face culling: winding mistakes would make the sphere vanish,
  // and the depth test already hides the back hemisphere.
  gl.disable(gl.CULL_FACE);
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0, 0, 0, 0);

  return {
    gl,
    prog,
    uRot: gl.getUniformLocation(prog, 'uRot'),
    uCanvas: gl.getUniformLocation(prog, 'uCanvas'),
    uCenter: gl.getUniformLocation(prog, 'uCenter'),
    uR: gl.getUniformLocation(prog, 'uR'),
    uLight: gl.getUniformLocation(prog, 'uLight'),
    indexCount: geo.indices.length,
  };
}

// ── Emission particles (the only dots) ──────────────────────────────
type Particle = {
  wx: number;
  wy: number;
  wz: number;
  dist: number; // radial distance factor, 1 = on the surface
  age: number; // seconds
  life: number; // seconds
  size: number; // px at R = 240
  speed: number; // dist per second
};

const MAX_PARTICLES = 250;
const PARTICLE_LIFE_MIN = 2.5;
const PARTICLE_LIFE_MAX = 4.0;
const PARTICLE_MAX_DIST = 0.2; // drift ~20% beyond the limb, like the video

// ── Glow sprite ─────────────────────────────────────────────────────
// One pre-rendered radial sprite (white core -> cyan -> transparent).
// Every particle is a drawImage of this sprite, so the glow is cheap.
function makeGlowSprite(): HTMLCanvasElement {
  const S = 64;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(215,255,255,1)');
  g.addColorStop(0.18, 'rgba(200,253,255,0.95)');
  g.addColorStop(0.45, 'rgba(0,225,255,0.55)');
  g.addColorStop(0.75, 'rgba(0,200,255,0.14)');
  g.addColorStop(1, 'rgba(0,200,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return c;
}

// Light direction for the diffuse shading + rim: upper-left-front,
// matching the video (the bright rim sits on the upper-left limb).
const LIGHT: [number, number, number] = [-0.5, 0.55, 0.65];
const LIGHT_LEN = Math.hypot(...LIGHT);
const LIGHT_N: [number, number, number] = [
  LIGHT[0] / LIGHT_LEN,
  LIGHT[1] / LIGHT_LEN,
  LIGHT[2] / LIGHT_LEN,
];

// Strip fallback only (WebGL unavailable): finer 2px strips + the
// blurred texture, so the degraded path is still far smoother than
// the first attempt. Vertical segment edges (fraction of the strip's
// half-height, denser near the poles where latitude changes fastest).
const COL_W = 2;
const SEG_FRACS = [-1.0, -0.75, -0.45, 0.0, 0.45, 0.75, 1.0];

function SolidGlobe({ dark = false }: { dark?: boolean }) {
  const canvas2dRef = useRef<HTMLCanvasElement | null>(null);
  const canvasGlRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState(0);
  const darkRef = useRef(dark);
  darkRef.current = dark;

  // Texture: built once, on the client only (document does not exist
  // during the server prerender), and reused every frame.
  const textureRef = useRef<HTMLCanvasElement | null>(null);
  const spriteRef = useRef<HTMLCanvasElement | null>(null);

  // Drag-to-rotate state — same pattern as the live globe: phi/theta
  // refs, velocity gives inertia after release, decaying back to the
  // steady auto-rotate. dPhi = +dx so a right swipe rotates the globe
  // the same way your thumb moves.
  const phiRef = useRef(0.9);
  const thetaRef = useRef(0.2);
  const isDraggingRef = useRef(false);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const velocityRef = useRef<{ phi: number; theta: number }>({ phi: 0, theta: 0 });
  const particlesRef = useRef<Particle[]>([]);

  // Re-measure on any resize (including rotating the phone).
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      const next = viewportGlobeSize();
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setSize((prev) => (Math.abs(prev - next) > 4 ? next : prev));
      }, 120);
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  useEffect(() => {
    const canvas2d = canvas2dRef.current;
    const canvasGl = canvasGlRef.current;
    if (!canvas2d || !canvasGl || size <= 0) return;
    if (!textureRef.current) textureRef.current = buildTexture();
    const texture = textureRef.current;
    if (!spriteRef.current) spriteRef.current = makeGlowSprite();
    const sprite = spriteRef.current;
    const ctx = canvas2d.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas2d.width = Math.round(size * dpr);
    canvas2d.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Setting canvas width resets the WebGL context state, so GL
    // resources are (re)created here, after sizing.
    canvasGl.width = Math.round(size * dpr);
    canvasGl.height = Math.round(size * dpr);
    const glState = initGL(canvasGl, texture);

    const R = size * 0.4; // sphere radius, same as cobe (0.4 of width)
    const cx = size / 2;
    const cy = size / 2;
    const scale = R / 240; // particle sizes are tuned at R = 240

    let raf = 0;
    let lastT = performance.now();
    let elapsed = 0;

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
      lastT = now;
      elapsed += dt;
      const darkMode = darkRef.current;

      if (!isDraggingRef.current) {
        phiRef.current += 0.0035 + velocityRef.current.phi;
        thetaRef.current += velocityRef.current.theta;
        velocityRef.current.phi *= 0.95;
        velocityRef.current.theta *= 0.95;
        thetaRef.current = Math.max(-1, Math.min(1, thetaRef.current));
      }
      const phi = phiRef.current;
      const theta = thetaRef.current;

      // Rotation helpers — the per-frame sin/cos are computed once
      // here and shared. rotateVec rotates a unit vector; latAt
      // returns the texture latitude of a view-space point.
      const cosPhi = Math.cos(phi);
      const sinPhi = Math.sin(phi);
      const cosTheta = Math.cos(theta);
      const sinTheta = Math.sin(theta);
      const rotateVec = (x: number, y: number, z: number) => {
        const x2 = x * cosPhi + z * sinPhi;
        const z2 = -x * sinPhi + z * cosPhi;
        const y3 = y * cosTheta - z2 * sinTheta;
        const z3 = y * sinTheta + z2 * cosTheta;
        return { x: x2, y: y3, z: z3 };
      };
      const latAt = (dx: number, dy: number) => {
        const z = Math.sqrt(Math.max(0, 1 - dx * dx - dy * dy));
        const p = rotateVec(dx, dy, z);
        return Math.asin(Math.max(-1, Math.min(1, p.y)));
      };
      // Spawn one emission particle at a random near-limb surface
      // point (front hemisphere, projected radius 0.7..1.0 of R),
      // converted to world space with the CURRENT rotation so it
      // stays put once detached while the globe keeps turning.
      const spawnParticle = () => {
        for (let tries = 0; tries < 8; tries++) {
          const lat = Math.asin(Math.random() * 2 - 1);
          const lon = Math.random() * Math.PI * 2 - Math.PI;
          const x = Math.cos(lat) * Math.cos(lon);
          const y = Math.sin(lat);
          const z = Math.cos(lat) * Math.sin(lon);
          const p = rotateVec(x, y, z);
          if (p.z > 0 && p.z < 0.5) {
            const life =
              PARTICLE_LIFE_MIN + Math.random() * (PARTICLE_LIFE_MAX - PARTICLE_LIFE_MIN);
            particlesRef.current.push({
              wx: p.x,
              wy: p.y,
              wz: p.z,
              dist: 1,
              age: 0,
              life,
              size: 2.2 + Math.random() * 0.6,
              speed: PARTICLE_MAX_DIST / life,
            });
            return;
          }
        }
      };

      ctx.clearRect(0, 0, size, size);

      // ── Solid sphere ──
      if (glState) {
        // WebGL textured sphere: one draw call, proper per-pixel
        // texture mapping, so coastlines are smooth curves.
        const { gl } = glState;
        gl.viewport(0, 0, canvasGl.width, canvasGl.height);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        const bx = rotateVec(1, 0, 0);
        const by = rotateVec(0, 1, 0);
        const bz = rotateVec(0, 0, 1);
        gl.uniformMatrix3fv(
          glState.uRot,
          false,
          new Float32Array([bx.x, bx.y, bx.z, by.x, by.y, by.z, bz.x, bz.y, bz.z]),
        );
        gl.uniform2f(glState.uCanvas, canvasGl.width, canvasGl.height);
        gl.uniform2f(glState.uCenter, (size / 2) * dpr, (size / 2) * dpr);
        gl.uniform1f(glState.uR, R * dpr);
        gl.uniform3f(glState.uLight, LIGHT_N[0], LIGHT_N[1], LIGHT_N[2]);
        gl.drawElements(gl.TRIANGLES, glState.indexCount, gl.UNSIGNED_SHORT, 0);
      } else {
        // ── Fallback: vertical texture strips (WebGL unavailable) ──
        // Same mapping as the first attempt, but with the blurred
        // texture and 2px strips — far smoother than the blocky
        // version Justin rejected.
        const W = LAND_MASK_W;
        const H = LAND_MASK_H;
        for (let sx = 0; sx < size; sx += COL_W) {
          const xMid = sx + COL_W / 2;
          const dx = (xMid - cx) / R;
          if (Math.abs(dx) >= 1) continue;
          const h = Math.sqrt(1 - dx * dx);
          const pc = rotateVec(dx, 0, h);
          const lonC = Math.atan2(pc.z, pc.x);
          const uC = Math.max(
            1,
            Math.min(W - 2, Math.floor((((lonC + Math.PI) / (Math.PI * 2)) * W) % W)),
          );
          for (let si = 0; si < SEG_FRACS.length - 1; si++) {
            const f0 = SEG_FRACS[si];
            const f1 = SEG_FRACS[si + 1];
            const dy0 = f0 * h;
            const dy1 = f1 * h;
            const yA = Math.round(cy - dy1 * R);
            const yB = Math.round(cy - dy0 * R);
            if (yB <= yA) continue;
            const latA = latAt(dx, dy1);
            const latB = latAt(dx, dy0);
            const vA = ((Math.PI / 2 - latA) / Math.PI) * H;
            const vB = ((Math.PI / 2 - latB) / Math.PI) * H;
            const v0 = Math.max(0, Math.min(vA, vB));
            const v1 = Math.min(H, Math.max(vA, vB));
            if (v1 - v0 <= 0) continue;
            ctx.drawImage(
              texture,
              uC - 1, v0, 3, v1 - v0,
              sx, yA, COL_W, yB - yA,
            );
          }
        }
        // Diffuse + limb fade, clipped to the disc (WebGL path does
        // this in the shader instead).
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, R, 0, Math.PI * 2);
        ctx.clip();
        const lg = ctx.createLinearGradient(
          cx - R * 0.7, cy - R * 0.7,
          cx + R * 0.7, cy + R * 0.7,
        );
        lg.addColorStop(0, 'rgba(190,255,255,0.20)');
        lg.addColorStop(0.55, 'rgba(0,0,0,0)');
        lg.addColorStop(1, 'rgba(0,0,8,0.42)');
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = lg;
        ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
        const lf = ctx.createRadialGradient(cx, cy, R * 0.55, cx, cy, R);
        lf.addColorStop(0, 'rgba(2,10,18,0)');
        lf.addColorStop(0.82, 'rgba(2,10,18,0)');
        lf.addColorStop(1, 'rgba(2,10,18,0.75)');
        ctx.fillStyle = lf;
        ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
        ctx.restore();
      }

      // Bright rim crescent on the lit (upper-left) limb, like the
      // video. Drawn as a soft arc stroke, additive so it glows.
      const lightAngle = Math.atan2(-LIGHT_N[1], LIGHT_N[0]);
      ctx.save();
      ctx.globalCompositeOperation = darkMode ? 'lighter' : 'source-over';
      ctx.strokeStyle = 'rgba(0,253,224,0.75)';
      ctx.lineWidth = Math.max(2, 9 * scale);
      ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(0,253,224,0.9)';
      ctx.shadowBlur = 18 * scale;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.985, lightAngle - 1.0, lightAngle + 1.0);
      ctx.stroke();
      ctx.restore();

      // ── South-pole glow ──
      // The video has a bright glowing cluster at the south pole
      // (Antarctica + the pole cap). A soft pulsing glow there.
      const sp = rotateVec(0, -1, 0);
      if (sp.z > 0) {
        const pulse = 0.75 + 0.25 * Math.sin(elapsed * 1.6);
        const gs = R * 0.34 * pulse;
        ctx.globalCompositeOperation = darkMode ? 'lighter' : 'source-over';
        ctx.globalAlpha = 0.5;
        ctx.drawImage(sprite, cx + sp.x * R - gs, cy - sp.y * R - gs, gs * 2, gs * 2);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }

      // ── Emission particles (the only dots) ──
      // Spawn ~2 per frame (≈120/s at 60fps); with a ~3s life that
      // holds ~250 alive at steady state — the halo the video shows
      // once it has built up, without the globe ever depleting.
      ctx.globalCompositeOperation = darkMode ? 'lighter' : 'source-over';
      if (particlesRef.current.length < MAX_PARTICLES) {
        spawnParticle();
        if (particlesRef.current.length < MAX_PARTICLES) spawnParticle();
      }
      const parts = particlesRef.current;
      for (let i = parts.length - 1; i >= 0; i--) {
        const pt = parts[i];
        pt.age += dt;
        if (pt.age >= pt.life) {
          parts.splice(i, 1);
          continue;
        }
        pt.dist += pt.speed * dt;
        const t = pt.age / pt.life;
        const alpha = (1 - t) * 0.95;
        const s = pt.size * scale * (1 - t * 0.25);
        ctx.globalAlpha = alpha;
        ctx.drawImage(
          sprite,
          cx + pt.wx * pt.dist * R - s,
          cy - pt.wy * pt.dist * R - s,
          s * 2,
          s * 2,
        );
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [size]);

  // Drag to rotate — same as the live globe.
  const handlePointerDown = (e: React.PointerEvent) => {
    isDraggingRef.current = true;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    velocityRef.current = { phi: 0, theta: 0 };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDraggingRef.current || !lastPointerRef.current) return;
    const dx = e.clientX - lastPointerRef.current.x;
    const dy = e.clientY - lastPointerRef.current.y;
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    const dPhi = dx * 0.005;
    const dTheta = dy * 0.005;
    phiRef.current += dPhi;
    thetaRef.current = Math.max(-1, Math.min(1, thetaRef.current + dTheta));
    velocityRef.current = { phi: dPhi, theta: dTheta };
  };
  const handlePointerUp = () => {
    isDraggingRef.current = false;
    lastPointerRef.current = null;
  };

  // Soft dark stage behind the globe so the cyan pops — gentle in
  // dark mode (the background is already near-black), stronger in
  // light mode. Now a CSS radial gradient behind both canvases (it
  // used to be painted on the 2D canvas, which would dim the WebGL
  // sphere sitting underneath it).
  const vigMax = dark ? 45 : 75;
  const stageAlpha = (vigMax / 255).toFixed(3);
  const stageMid = ((vigMax * 0.35) / 255).toFixed(3);

  return (
    <div
      className="relative"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      style={{
        width: size || '100vw',
        height: size || '100vw',
        touchAction: 'none',
        cursor: 'grab',
      }}
    >
      <div
        aria-hidden
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          width: size ? size * 2.4 : 0,
          height: size ? size * 2.4 : 0,
          transform: 'translate(-50%, -50%)',
          background: `radial-gradient(circle, rgba(2,10,18,${stageAlpha}) 0%, rgba(2,10,18,${stageMid}) 55%, rgba(2,10,18,0) 100%)`,
          pointerEvents: 'none',
        }}
      />
      <canvas
        ref={canvasGlRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', aspectRatio: 1 }}
      />
      <canvas
        ref={canvas2dRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', aspectRatio: 1 }}
      />
    </div>
  );
}

export default SolidGlobe;
