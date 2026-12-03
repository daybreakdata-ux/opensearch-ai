'use client';

import React, { useEffect, useRef, useState } from 'react';
import { LAND_MASK_B64, LAND_MASK_W, LAND_MASK_H } from './landMask';

// ── Solid globe (test page only) ────────────────────────────────────
// Justin's 2026-12-03 pick: the same look as the particle-globe video
// (cyan, glowing, rotating, particles exploding off it) but with a
// SMOOTH sphere instead of dots — the 30,000-dot version stuttered on
// his moto g power 2025, and he asked "does it have to be dots".
// It does not: the sphere here is a continuous surface, rendered by
// mapping the high-res land mask onto the sphere as a texture.
//
// How the sphere is drawn (validated with a Python replica before
// building): the 1024x512 land mask is pre-rendered once into an
// offscreen texture canvas (land = cyan, ocean = dark navy, 2x2
// smoothed for anti-aliased coastlines). Each frame the visible disc
// is drawn as vertical strips — one texture COLUMN per screen column —
// each strip split into 6 vertical segments (denser near the poles,
// where latitude changes fastest with screen y), every segment drawn
// from its own correct texture latitude range. That piecewise-linear
// mapping is what keeps the poles from smearing (a single linear
// stretch per strip draws Antarctica far too tall). No per-dot drawing
// for the sphere: ~80 strips x 6 segments = ~480 small drawImages,
// ~60x fewer than the 30,000 dots, which is why it stays smooth.
// Lighting (diffuse + rim + limb fade) is cheap gradient overlays
// clipped to the disc. The emission particles are the only dots.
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

// Pre-render the land mask into an offscreen texture canvas (built
// once, reused every frame — the sphere is never re-rasterized).
// Land = cyan with a whisper of brightness variation so the surface
// is not perfectly flat; ocean = very dark navy. A 2x2 average of
// the 1-bit mask gives anti-aliased coastlines.
function buildTexture(): HTMLCanvasElement {
  const mask = decodeMask();
  const c = document.createElement('canvas');
  c.width = LAND_MASK_W;
  c.height = LAND_MASK_H;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(LAND_MASK_W, LAND_MASK_H);
  const d = img.data;
  for (let y = 0; y < LAND_MASK_H; y++) {
    for (let x = 0; x < LAND_MASK_W; x++) {
      // 2x2 box average of the mask (wraps horizontally).
      const v =
        (maskAt(mask, x, y) +
          maskAt(mask, x + 1, y) +
          maskAt(mask, x, y + 1) +
          maskAt(mask, x + 1, y + 1)) /
        4;
      // Subtle brightness variation so the land is not a flat slab.
      const n = 0.92 + 0.16 * ((((x * 7 + y * 13) % 5) + 5) % 5) / 4;
      const lr = 0 * n;
      const lg = 225 * n;
      const lb = 255 * n;
      const or_ = 2;
      const og = 10;
      const ob = 18;
      const i = (y * LAND_MASK_W + x) * 4;
      d[i] = or_ + (lr - or_) * v;
      d[i + 1] = og + (lg - og) * v;
      d[i + 2] = ob + (lb - ob) * v;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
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

// Strip width (px) and vertical segment edges (as a fraction of the
// strip's half-height, denser near the poles where latitude changes
// fastest with screen y).
const COL_W = 6;
const SEG_FRACS = [-1.0, -0.75, -0.45, 0.0, 0.45, 0.75, 1.0];

function SolidGlobe({ dark = false }: { dark?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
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
    const canvas = canvasRef.current;
    if (!canvas || size <= 0) return;
    if (!textureRef.current) textureRef.current = buildTexture();
    const texture = textureRef.current;
    if (!spriteRef.current) spriteRef.current = makeGlowSprite();
    const sprite = spriteRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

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

      // Soft dark stage behind the globe so the cyan pops — gentle
      // in dark mode (the background is already near-black), stronger
      // in light mode. Wide radius + soft falloff so it never reads as
      // a hard disc.
      const vigR = R * 3.0;
      const vig = ctx.createRadialGradient(cx, cy, 0, cx, cy, vigR);
      const vigMax = darkMode ? 45 : 75;
      vig.addColorStop(0, `rgba(2,10,18,${vigMax / 255})`);
      vig.addColorStop(0.55, `rgba(2,10,18,${((vigMax * 0.35) | 0) / 255})`);
      vig.addColorStop(1, 'rgba(2,10,18,0)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, size, size);

      // ── Solid sphere: vertical texture strips, segmented ──
      // One texture COLUMN per screen column (the longitude at the
      // strip centre), each strip split into vertical segments so
      // the latitude mapping stays correct near the poles.
      const W = LAND_MASK_W;
      const H = LAND_MASK_H;
      for (let sx = 0; sx < size; sx += COL_W) {
        const xMid = sx + COL_W / 2;
        const dx = (xMid - cx) / R;
        if (Math.abs(dx) >= 1) continue;
        const h = Math.sqrt(1 - dx * dx);
        // Longitude at the strip centre (dy = 0): view (dx, 0, h).
        const pc = rotateVec(dx, 0, h);
        const lonC = Math.atan2(pc.z, pc.x);
        // Texture column for that longitude. Clamped to [1, W-2] so
        // the 3px-wide source slice never runs off the texture edge
        // (the map wraps, so a 1px shift at the seam is invisible).
        const uC = Math.max(
          1,
          Math.min(W - 2, Math.floor((((lonC + Math.PI) / (Math.PI * 2)) * W) % W)),
        );
        for (let si = 0; si < SEG_FRACS.length - 1; si++) {
          const f0 = SEG_FRACS[si];
          const f1 = SEG_FRACS[si + 1];
          const dy0 = f0 * h;
          const dy1 = f1 * h;
          // Screen y for dy: sy = cy - dy*R (screen y down, 3D y up).
          // dy1 is the larger dy, so it is the TOP of the segment.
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

      // ── Lighting overlays, clipped to the disc ──
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.clip();
      // Diffuse: brighten the lit (upper-left) side, darken the far
      // (lower-right) side. A single linear gradient, source-atop so
      // it only touches the disc.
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
      // Limb fade: darken the edge so the sphere melts into the
      // background instead of ending in a hard circle.
      const lf = ctx.createRadialGradient(cx, cy, R * 0.55, cx, cy, R);
      lf.addColorStop(0, 'rgba(2,10,18,0)');
      lf.addColorStop(0.82, 'rgba(2,10,18,0)');
      lf.addColorStop(1, 'rgba(2,10,18,0.75)');
      ctx.fillStyle = lf;
      ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
      ctx.restore();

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
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height: '100%', aspectRatio: 1 }}
      />
    </div>
  );
}

export default SolidGlobe;
