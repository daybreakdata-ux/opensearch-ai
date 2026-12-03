'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';

// ── Constellation starfield (test page only) ────────────────────────
// A calm starfield that reads as constellations, not random stars.
// Orion is the hero: its seven main stars are placed from real J2000
// coordinates (Wikipedia, "List of stars in Orion") and connected as
// the hourglass + belt, brighter than everything else. A few neighbours
// (Taurus/Hyades, Canis Major, Gemini's foot) are suggested dimly
// around it; the rest is faint background stars that twinkle. The
// whole field drifts very slowly. Cyan/white to match Orion's
// palette, canvas-based like the particle globe. A soft dark stage
// sits behind the field so the stars read in light mode too.
//
// Projection: RA (hours) -> x, Dec (degrees) -> y, linear in angle
// (the field is small and near the celestial equator, so the
// distortion is negligible). RA is inverted — higher RA is east,
// which appears to the LEFT when facing south — so Betelgeuse
// (highest RA of the seven) sits upper-left, Rigel (lowest RA)
// lower-right, exactly as Orion looks in the northern winter sky.

function viewportSize() {
  if (typeof window === 'undefined') return 0;
  return Math.max(
    160,
    Math.min(window.innerWidth * 0.85, window.innerHeight * 0.65, 600),
  );
}

type StarDef = {
  name: string;
  raH: number; // right ascension, hours (J2000)
  dec: number; // declination, degrees (J2000)
  mag: number; // visual magnitude — lower = brighter
  group: 'orion' | 'taurus' | 'canis' | 'gemini';
};

// Orion's seven main stars (Wikipedia, "List of stars in Orion").
const ORION_MAIN: StarDef[] = [
  { name: 'Betelgeuse', raH: 5.919, dec: 7.407, mag: 0.42, group: 'orion' },
  { name: 'Bellatrix', raH: 5.418, dec: 6.35, mag: 1.64, group: 'orion' },
  { name: 'Alnitak', raH: 5.679, dec: -1.943, mag: 1.88, group: 'orion' },
  { name: 'Alnilam', raH: 5.604, dec: -1.202, mag: 1.69, group: 'orion' },
  { name: 'Mintaka', raH: 5.533, dec: -0.299, mag: 2.2, group: 'orion' },
  { name: 'Saiph', raH: 5.796, dec: -9.669, mag: 2.07, group: 'orion' },
  { name: 'Rigel', raH: 5.242, dec: -8.202, mag: 0.18, group: 'orion' },
];

// The sword, hanging below the belt. M42 (Orion Nebula) is a soft
// glow, not a hard star; Iota Orionis is the faint star below it.
const M42 = { raH: 5.588, dec: -5.391 };
const SWORD: StarDef[] = [
  { name: 'Iota Orionis', raH: 5.59, dec: -5.91, mag: 2.75, group: 'orion' },
];

// Neighbours, dimmer — real coordinates, suggested faintly.
const NEIGHBORS: StarDef[] = [
  // Taurus — the Hyades V + Aldebaran, upper right of Orion.
  { name: 'Aldebaran', raH: 4.599, dec: 16.509, mag: 0.86, group: 'taurus' },
  { name: 'Gamma Tauri', raH: 4.33, dec: 15.628, mag: 3.65, group: 'taurus' },
  { name: 'Delta Tauri', raH: 4.294, dec: 17.542, mag: 3.77, group: 'taurus' },
  { name: 'Epsilon Tauri', raH: 4.477, dec: 19.179, mag: 3.53, group: 'taurus' },
  { name: 'Theta Tauri', raH: 4.476, dec: 15.96, mag: 3.84, group: 'taurus' },
  // Canis Major — Sirius + Mirzam, lower left.
  { name: 'Sirius', raH: 6.752, dec: -16.716, mag: -1.46, group: 'canis' },
  { name: 'Mirzam', raH: 6.378, dec: -17.957, mag: 1.98, group: 'canis' },
  // Gemini — Alhena, the foot, upper left edge (the rest of Gemini
  // is off-canvas, so it stands alone as a bright background star).
  { name: 'Alhena', raH: 6.637, dec: 16.399, mag: 1.93, group: 'gemini' },
];

// Hourglass + belt. The belt is the three-star line in the middle.
const ORION_LINES: [string, string][] = [
  ['Betelgeuse', 'Bellatrix'],
  ['Betelgeuse', 'Alnitak'],
  ['Bellatrix', 'Mintaka'],
  ['Alnitak', 'Alnilam'],
  ['Alnilam', 'Mintaka'],
  ['Alnitak', 'Saiph'],
  ['Mintaka', 'Rigel'],
  ['Saiph', 'Rigel'],
];
// Hyades V, two arms out of Aldebaran (the eye).
const TAURUS_LINES: [string, string][] = [
  ['Aldebaran', 'Gamma Tauri'],
  ['Aldebaran', 'Epsilon Tauri'],
];
const CANIS_LINES: [string, string][] = [['Sirius', 'Mirzam']];

// Field window (RA hours, Dec degrees). Orion spans ~40% of the
// canvas height here and sits centred; neighbours land near the edges.
const RA_MIN_H = 4.38;
const RA_MAX_H = 6.78;
const DEC_MIN = -18;
const DEC_MAX = 18;
const RA_C_DEG = ((RA_MIN_H + RA_MAX_H) / 2) * 15;
const DEC_C = 0;
const SPAN_DEG = (RA_MAX_H - RA_MIN_H) * 15; // ~36 deg, the wide axis

// Core diameter (px at a 600px canvas) from visual magnitude.
function magToSize(mag: number): number {
  return Math.max(1.2, 5.0 - mag * 0.8);
}

// One pre-rendered glow sprite (white core -> cyan -> transparent),
// same idea as the particle globe's sprite: every star is a
// drawImage of it, so the glow is cheap.
function makeGlowSprite(): HTMLCanvasElement {
  const S = 64;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(230,255,255,1)');
  g.addColorStop(0.18, 'rgba(205,250,255,0.95)');
  g.addColorStop(0.45, 'rgba(0,225,255,0.55)');
  g.addColorStop(0.75, 'rgba(0,200,255,0.14)');
  g.addColorStop(1, 'rgba(0,200,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return c;
}

type PlacedStar = {
  x: number; // canvas fraction (0..1), resolved per frame against size
  y: number;
  size: number; // core diameter, px at a 600px canvas
  baseAlpha: number;
  phase: number; // twinkle phase
  speed: number; // twinkle speed, rad/s
  twinkleAmp: number; // how much it twinkles (Orion main: subtle)
  group: StarDef['group'] | 'bg';
};

function project(raH: number, dec: number): { x: number; y: number } {
  // RA in degrees; higher RA is east = LEFT on screen (facing south).
  const k = 0.94 / SPAN_DEG;
  return {
    x: 0.5 + (RA_C_DEG - raH * 15) * k,
    y: 0.5 - (dec - DEC_C) * k,
  };
}

const BG_STAR_COUNT = 260;

export default function Constellation({ dark = false }: { dark?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState(0);
  const darkRef = useRef(dark);
  darkRef.current = dark;
  const spriteRef = useRef<HTMLCanvasElement | null>(null);

  // Figure stars: projected once (fractions of the canvas), so they
  // survive resizes. Background stars: random in the same window.
  const stars = useMemo<PlacedStar[]>(() => {
    const out: PlacedStar[] = [];
    const push = (d: StarDef, baseAlpha: number, twinkleAmp: number) => {
      const p = project(d.raH, d.dec);
      out.push({
        x: p.x,
        y: p.y,
        size: magToSize(d.mag),
        baseAlpha,
        phase: Math.random() * Math.PI * 2,
        speed: 0.4 + Math.random() * 0.8,
        twinkleAmp,
        group: d.group,
      });
    };
    // Orion main: brightest, steadiest (they are the landmarks).
    for (const d of ORION_MAIN) push(d, 0.98, 0.12);
    // Sword star: faint, below the belt.
    for (const d of SWORD) push(d, 0.7, 0.2);
    // Neighbours: dimmer.
    for (const d of NEIGHBORS) push(d, 0.75, 0.2);
    // Background: faint pinpricks, no lines, twinkle freely.
    for (let i = 0; i < BG_STAR_COUNT; i++) {
      const raH = RA_MIN_H + Math.random() * (RA_MAX_H - RA_MIN_H);
      const dec = DEC_MIN + Math.random() * (DEC_MAX - DEC_MIN);
      const mag = 3.5 + Math.random() * 3.0;
      const p = project(raH, dec);
      out.push({
        x: p.x,
        y: p.y,
        size: magToSize(mag),
        baseAlpha: 0.35 + Math.random() * 0.45,
        phase: Math.random() * Math.PI * 2,
        speed: 0.4 + Math.random() * 1.2,
        twinkleAmp: 0.35,
        group: 'bg',
      });
    }
    return out;
  }, []);

  // Projected line endpoints (canvas fractions), resolved once.
  const lines = useMemo(() => {
    const byName = new Map<string, { x: number; y: number }>();
    const all = [...ORION_MAIN, ...SWORD, ...NEIGHBORS];
    for (const d of all) byName.set(d.name, project(d.raH, d.dec));
    const seg = (pairs: [string, string][]) =>
      pairs
        .map(([a, b]) => {
          const pa = byName.get(a);
          const pb = byName.get(b);
          if (!pa || !pb) return null;
          return { ax: pa.x, ay: pa.y, bx: pb.x, by: pb.y };
        })
        .filter((s): s is NonNullable<typeof s> => s !== null);
    return {
      orion: seg(ORION_LINES),
      taurus: seg(TAURUS_LINES),
      canis: seg(CANIS_LINES),
    };
  }, []);
  const m42 = useMemo(() => project(M42.raH, M42.dec), []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      const next = viewportSize();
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

    const cx = size / 2;
    const cy = size / 2;
    const sc = size / 600; // star sizes are tuned at a 600px canvas

    let raf = 0;
    let lastT = performance.now();

    const draw = (now: number) => {
      const t = now / 1000;
      lastT = now;
      const darkMode = darkRef.current;
      ctx.clearRect(0, 0, size, size);

      // Soft dark stage behind the field so cyan stars pop — gentle
      // in dark mode (background already near-black), stronger in
      // light mode. Same approach as the particle globe: a wide
      // radial falloff, never a hard disc.
      const vigR = size * 0.62;
      const vig = ctx.createRadialGradient(cx, cy, 0, cx, cy, vigR);
      const vigMax = darkMode ? 70 : 120;
      vig.addColorStop(0, `rgba(2,10,18,${vigMax / 255})`);
      vig.addColorStop(0.6, `rgba(2,10,18,${((vigMax * 0.4) | 0) / 255})`);
      vig.addColorStop(1, 'rgba(2,10,18,0)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, size, size);

      // The whole field drifts very slowly (a few px, ~40-60 s
      // period) — a gentle breathing, not a pan. Orion stays centred.
      const dx = 4 * Math.sin((t * Math.PI * 2) / 47);
      const dy = 3 * Math.sin((t * Math.PI * 2) / 61 + 1.3);

      ctx.globalCompositeOperation = darkMode ? 'lighter' : 'source-over';

      // ── Constellation lines (behind the stars) ──
      const line = (
        segs: { ax: number; ay: number; bx: number; by: number }[],
        alpha: number,
        width: number,
      ) => {
        ctx.strokeStyle = `rgba(34,211,238,${alpha})`;
        ctx.lineWidth = Math.max(0.7, width * sc);
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (const s of segs) {
          ctx.moveTo(s.ax * size + dx, s.ay * size + dy);
          ctx.lineTo(s.bx * size + dx, s.by * size + dy);
        }
        ctx.stroke();
      };
      // Orion hourglass + belt: the visible figure. Belt a touch
      // brighter — it is the part everyone recognises first.
      line(lines.orion, darkMode ? 0.38 : 0.34, 1.1);
      line(lines.taurus, darkMode ? 0.16 : 0.14, 0.9);
      line(lines.canis, darkMode ? 0.16 : 0.14, 0.9);

      // ── M42 (Orion Nebula): a soft diffuse glow below the belt ──
      const m42s = 16 * sc;
      ctx.globalAlpha = darkMode ? 0.4 : 0.32;
      ctx.drawImage(
        sprite,
        m42.x * size + dx - m42s,
        m42.y * size + dy - m42s,
        m42s * 2,
        m42s * 2,
      );

      // ── Stars ──
      for (const s of stars) {
        const a =
          s.baseAlpha * (1 - s.twinkleAmp + s.twinkleAmp * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase)));
        if (a <= 0.03) continue;
        // The sprite's bright core is ~half its drawn width, so draw
        // at 2x the core size (same convention as the particle globe).
        const w = s.size * sc * 2;
        ctx.globalAlpha = Math.min(1, a);
        ctx.drawImage(sprite, s.x * size + dx - w / 2, s.y * size + dy - w / 2, w, w);
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [size, stars, lines, m42]);

  return (
    <div
      className="relative"
      style={{ width: size || '100vw', height: size || '100vw' }}
    >
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height: '100%', aspectRatio: 1 }}
      />
    </div>
  );
}
