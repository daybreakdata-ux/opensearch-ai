'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LAND_MASK_B64, LAND_MASK_W, LAND_MASK_H } from './landMask';

// ── Particle globe (test page only) ─────────────────────────────────
// A code recreation of the Shutterstock particle-globe video Justin
// sent (2026-12-02): the Earth as glowing cyan dots forming the
// continents, rotating, with particles continuously exploding /
// drifting off the surface outward and fading. The video file itself
// is NEVER used (watermarked stock) — everything here is rendered
// live on a 2D canvas from a land mask, so there is no watermark and
// it stays crisp at any size.
//
// How the video behaves (measured from the frames, not guessed):
// - Dots only on land, dense clusters = continents; oceans empty.
// - Bright cyan-white dots, teal #00FDE0 to sky cyan #00D8FF range.
// - A bright rim arc on the lit limb (upper-left) and a glowing
//   cluster at the south pole.
// - Particles detach from the limb all around, drift outward ~15-20%
//   beyond the limb and fade. Emission is continuous (the halo builds
//   over ~15 s in the video, then holds steady); here it runs at a
//   steady state so the globe never depletes.
// - The globe rotates slowly; the halo and rim travel with it.
//
// Land data: Natural Earth land polygons (world-atlas land-50m),
// rasterized to a 1024x512 1-bit map in ./landMask.ts. Dots are
// rejection-sampled from it, area-correctly (uniform on the sphere),
// so the continents match a real world map with crisp 50m coastlines.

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

// ── Land mask + dot sampling ────────────────────────────────────────
function decodeMask(): Uint8Array {
  const bin = atob(LAND_MASK_B64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function isLand(mask: Uint8Array, x: number, y: number): boolean {
  const xi = Math.max(0, Math.min(LAND_MASK_W - 1, x | 0));
  const yi = Math.max(0, Math.min(LAND_MASK_H - 1, y | 0));
  const idx = yi * LAND_MASK_W + xi;
  return ((mask[idx >> 3] >> (7 - (idx & 7))) & 1) === 1;
}

type LandDot = {
  // Unit vector on the sphere, precomputed at sample time so the frame
  // loop never does trig per dot (that is what makes 30,000 dots
  // affordable — per frame each dot is only a rotation + a draw).
  x: number;
  y: number;
  z: number;
  bright: number; // 0.55..1 per-dot brightness variation
  size: number; // 0.8..1.2 per-dot size variation
};

const LAND_DOT_COUNT = 30000;

function sampleLandDots(count: number): LandDot[] {
  const mask = decodeMask();
  const dots: LandDot[] = [];
  let guard = 0;
  while (dots.length < count && guard++ < count * 40) {
    // Sample uniformly ON the sphere (lat = asin(2u-1)), not uniformly
    // in mask pixels — equirectangular pixels near the poles cover far
    // less area, so pixel-uniform sampling over-densifies the poles.
    // Area-correct sampling keeps the dot density even everywhere, and
    // the 1024x512 mask has real polar land (Antarctica, Arctic
    // islands), so no pole-cap thinning is needed any more.
    const lat = Math.asin(Math.random() * 2 - 1);
    const lon = Math.random() * Math.PI * 2 - Math.PI;
    const x = ((lon + Math.PI) / (Math.PI * 2)) * LAND_MASK_W;
    const y = ((Math.PI / 2 - lat) / Math.PI) * LAND_MASK_H;
    if (!isLand(mask, x, y)) continue;
    dots.push({
      x: Math.cos(lat) * Math.cos(lon),
      y: Math.sin(lat),
      z: Math.cos(lat) * Math.sin(lon),
      bright: 0.55 + Math.random() * 0.45,
      size: 0.8 + Math.random() * 0.4,
    });
  }
  return dots;
}

// ── Arcs (same CDN endpoints as the live globe) ─────────────────────
const CDN_ARCS = [
  { id: 'cdn-arc-1', from: [38.95, -77.45] as [number, number], to: [49.01, 2.55] as [number, number], traffic: '2.4 TB/s' },
  { id: 'cdn-arc-2', from: [37.62, -122.38] as [number, number], to: [35.55, 139.78] as [number, number], traffic: '1.8 TB/s' },
  { id: 'cdn-arc-3', from: [49.01, 2.55] as [number, number], to: [1.36, 103.99] as [number, number], traffic: '1.2 TB/s' },
  { id: 'cdn-arc-4', from: [38.95, -77.45] as [number, number], to: [-23.43, -46.47] as [number, number], traffic: '890 GB/s' },
  { id: 'cdn-arc-5', from: [35.55, 139.78] as [number, number], to: [-33.95, 151.18] as [number, number], traffic: '720 GB/s' },
  { id: 'cdn-arc-6', from: [49.01, 2.55] as [number, number], to: [19.09, 72.87] as [number, number], traffic: '650 GB/s' },
];
const ARC_HEIGHT = 0.25; // lift above the surface, in sphere radii
const ARC_STEPS = 40;

// A point on an arc path, precomputed in lat/lon + lift so the frame
// loop only has to rotate and project it.
type ArcPoint = { lat: number; lon: number; lift: number };

function arcPath(from: [number, number], to: [number, number]): ArcPoint[] {
  const pts: ArcPoint[] = [];
  const fLat = (from[0] * Math.PI) / 180;
  const fLon = (from[1] * Math.PI) / 180;
  const tLat = (to[0] * Math.PI) / 180;
  const tLon = (to[1] * Math.PI) / 180;
  for (let i = 0; i <= ARC_STEPS; i++) {
    const t = i / ARC_STEPS;
    // Slerp-ish: interpolate the 3D unit vectors, then back to lat/lon.
    const fx = Math.cos(fLat) * Math.cos(fLon);
    const fy = Math.sin(fLat);
    const fz = Math.cos(fLat) * Math.sin(fLon);
    const tx = Math.cos(tLat) * Math.cos(tLon);
    const ty = Math.sin(tLat);
    const tz = Math.cos(tLat) * Math.sin(tLon);
    const dot = Math.max(-1, Math.min(1, fx * tx + fy * ty + fz * tz));
    const omega = Math.acos(dot);
    const s = Math.sin(omega);
    let x: number, y: number, z: number;
    if (s < 1e-6) {
      x = fx; y = fy; z = fz;
    } else {
      const a = Math.sin((1 - t) * omega) / s;
      const b = Math.sin(t * omega) / s;
      x = a * fx + b * tx;
      y = a * fy + b * ty;
      z = a * fz + b * tz;
    }
    const lat = Math.asin(Math.max(-1, Math.min(1, y)));
    const lon = Math.atan2(z, x);
    pts.push({ lat, lon, lift: Math.sin(t * Math.PI) * ARC_HEIGHT });
  }
  return pts;
}

// ── Emission particles ──────────────────────────────────────────────
type Particle = {
  // World-space unit vector (already rotated at spawn, so it stays
  // fixed in view space once detached — it does not rotate with the
  // globe any more).
  wx: number;
  wy: number;
  wz: number;
  dist: number; // radial distance factor, 1 = on the surface
  age: number; // seconds
  life: number; // seconds
  size: number; // px at R = 240
  speed: number; // dist per second
};

const MAX_PARTICLES = 380;
const PARTICLE_LIFE_MIN = 2.5;
const PARTICLE_LIFE_MAX = 4.0;
const PARTICLE_MAX_DIST = 0.2; // drift ~20% beyond the limb, like the video

// ── Glow sprite ─────────────────────────────────────────────────────
// One pre-rendered radial sprite (white core -> cyan -> transparent).
// Every dot and particle is a drawImage of this sprite, so the glow
// is cheap. The sprite is cyan-tinted, matching the video's dots
// (teal #00FDE0 to sky cyan #00D8FF, cores near-white).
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

function ParticleGlobe({ dark = false, showArcs = false }: { dark?: boolean; showArcs?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState(0);
  // Refs the animation loop reads (so it never restarts on a prop change).
  const darkRef = useRef(dark);
  darkRef.current = dark;
  const showArcsRef = useRef(showArcs);
  showArcsRef.current = showArcs;

  // Land dots: sampled once, as unit vectors, so they survive resizes.
  const landDots = useMemo(() => sampleLandDots(LAND_DOT_COUNT), []);
  // Arc paths: precomputed once.
  const arcPaths = useMemo(() => CDN_ARCS.map((a) => arcPath(a.from, a.to)), []);
  // Glow sprite: rendered once.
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
    const scale = R / 240; // dot sizes are tuned at R = 240

    // Rotation helpers live inside draw() (below), where the current
    // phi/theta are read from refs each frame — the per-frame sin/cos
    // are computed once there and shared by both helpers, and land
    // dots use precomputed unit vectors so there is no trig per dot.

    let raf = 0;
    let lastT = performance.now();
    let elapsed = 0;

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
      lastT = now;
      elapsed += dt;
      const darkMode = darkRef.current;
      const arcsOn = showArcsRef.current;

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
      // here and shared. Land dots use precomputed unit vectors, so
      // there is no trig per dot (that is what makes 30,000 dots
      // affordable); lat/lon points (arcs, south pole, spawns) go
      // through rotate(), which converts then rotates.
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
      const rotate = (lat: number, lon: number) => {
        const x = Math.cos(lat) * Math.cos(lon);
        const y = Math.sin(lat);
        const z = Math.cos(lat) * Math.sin(lon);
        return rotateVec(x, y, z);
      };
      // Spawn one emission particle at a random near-limb surface
      // point (front hemisphere, projected radius 0.7..1.0 of R),
      // converted to world space with the CURRENT rotation so it
      // stays put once detached while the globe keeps turning.
      const spawnParticle = () => {
        for (let tries = 0; tries < 8; tries++) {
          const lat = Math.asin(Math.random() * 2 - 1);
          const lon = Math.random() * Math.PI * 2 - Math.PI;
          const p = rotate(lat, lon);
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

      // Soft dark stage behind the globe so the cyan dots pop — gentle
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

      // Dots + particles: additive ('lighter') in dark mode so dense
      // clusters bloom like the video on black; plain source-over in
      // light mode so the cyan still reads on a light background
      // (additive on white would wash out to white).
      ctx.globalCompositeOperation = darkMode ? 'lighter' : 'source-over';

      // ── Land dots ──
      for (let i = 0; i < landDots.length; i++) {
        const d = landDots[i];
        const p = rotateVec(d.x, d.y, d.z);
        if (p.z <= 0.02) continue;
        // Fade near the limb (edge-on dots), smoothstepped.
        let vis = p.z / 0.22;
        vis = vis > 1 ? 1 : vis;
        vis = vis * vis * (3 - 2 * vis);
        // Diffuse lighting: lit side bright, dark side dim but visible.
        const dif = Math.max(0, p.x * LIGHT_N[0] + p.y * LIGHT_N[1] + p.z * LIGHT_N[2]);
        const lit = 0.3 + 0.7 * dif;
        // Rim light: dots near the limb on the lit side get a boost,
        // making the bright crescent arc on the upper-left edge.
        const rim = (1 - p.z) * (1 - p.z) * Math.max(0, dif - 0.15) * 0.9;
        const alpha = Math.min(1, d.bright * lit * vis + rim);
        if (alpha <= 0.03) continue;
        // Fine dots, like the video: the glow sprite's bright core is
        // roughly half its drawn width, so a base of 2.2 draws ~4.4px
        // wide and reads as a ~2px bright dot at R = 240 — the video's
        // dots are ~1-2px at R = 204. (Was 3.0: coarse blobs.)
        const s = 2.2 * d.size * scale;
        ctx.globalAlpha = alpha;
        ctx.drawImage(sprite, cx + p.x * R - s, cy - p.y * R - s, s * 2, s * 2);
      }

      // ── South-pole glow ──
      // The video has a bright glowing cluster at the south pole
      // (Antarctica + the pole cap). A soft pulsing glow there.
      const sp = rotate(-Math.PI / 2, 0);
      if (sp.z > 0) {
        const pulse = 0.75 + 0.25 * Math.sin(elapsed * 1.6);
        const gs = R * 0.34 * pulse;
        ctx.globalAlpha = 0.5;
        ctx.drawImage(sprite, cx + sp.x * R - gs, cy - sp.y * R - gs, gs * 2, gs * 2);
      }

      // ── Emission particles ──
      // Spawn ~2 per frame (≈120/s at 60fps); with a ~3s life that
      // holds ~350 alive at steady state — the halo the video shows
      // once it has built up, without the globe ever depleting.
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

      // ── Arcs ──
      if (arcsOn) {
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        for (let a = 0; a < arcPaths.length; a++) {
          const path = arcPaths[a];
          // Project the whole path first.
          const proj: { x: number; y: number; z: number }[] = [];
          for (let i = 0; i < path.length; i++) {
            const q = rotate(path[i].lat, path[i].lon);
            const r = 1 + path[i].lift;
            proj.push({ x: q.x * r, y: q.y * r, z: q.z * r });
          }
          // Wide soft pass, then a narrow bright pass. Segments that
          // dip behind the globe are skipped (broken line).
          for (const pass of [
            { w: 3.2 * scale, a: 0.22 },
            { w: 1.3 * scale, a: 0.9 },
          ]) {
            ctx.strokeStyle = `rgba(34,211,238,${pass.a})`;
            ctx.lineWidth = Math.max(0.8, pass.w);
            ctx.beginPath();
            let pen = false;
            for (let i = 0; i < proj.length; i++) {
              const p = proj[i];
              if (p.z <= 0.02) {
                pen = false;
                continue;
              }
              const sx = cx + p.x * R;
              const sy = cy - p.y * R;
              if (!pen) {
                ctx.moveTo(sx, sy);
                pen = true;
              } else {
                ctx.lineTo(sx, sy);
              }
            }
            ctx.stroke();
          }
          // Travelling pulse dot along the arc.
          const pulseT = (elapsed * 0.22 + a * 0.17) % 1;
          const fi = pulseT * ARC_STEPS;
          const i0 = Math.min(ARC_STEPS - 1, Math.floor(fi));
          const frac = fi - i0;
          const pa = proj[i0];
          const pb = proj[i0 + 1];
          const px = pa.x + (pb.x - pa.x) * frac;
          const py = pa.y + (pb.y - pa.y) * frac;
          const pz = pa.z + (pb.z - pa.z) * frac;
          if (pz > 0.02) {
            const ps = 4.5 * scale;
            ctx.globalAlpha = 0.95;
            ctx.drawImage(sprite, cx + px * R - ps, cy - py * R - ps, ps * 2, ps * 2);
          }
          // Traffic label at the arc midpoint (front-facing only).
          const mid = proj[Math.floor(ARC_STEPS / 2)];
          if (mid.z > 0.05) {
            const lx = cx + mid.x * R;
            const ly = cy - mid.y * R - 14 * scale;
            ctx.globalAlpha = 0.95;
            ctx.font = `${Math.max(9, 10 * scale)}px monospace`;
            const label = CDN_ARCS[a].traffic;
            const tw = ctx.measureText(label).width;
            const pad = 5;
            ctx.fillStyle = darkMode ? 'rgba(255,255,255,0.95)' : 'rgba(0,0,0,0.9)';
            ctx.fillRect(lx - tw / 2 - pad, ly - 8 * scale, tw + pad * 2, 14 * scale);
            ctx.fillStyle = darkMode ? '#000' : '#fff';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, lx, ly - 1 * scale);
          }
        }
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [size, landDots, arcPaths]);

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

export default ParticleGlobe;
