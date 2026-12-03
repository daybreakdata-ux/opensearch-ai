'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';

// ── Neural network (test page only) ─────────────────────────────────
// A calm field of nodes drifting slowly in random directions and
// bouncing gently off the edges. When two nodes come within range a
// thin cyan line fades in between them; when they drift apart it
// fades out. Nodes pulse slowly; a few are slightly larger/brighter
// "hubs". Cyan to match Orion's palette, canvas-based like the
// particle globe. A soft dark stage sits behind the field so the
// nodes and lines read in light mode too. Motion is deliberately
// slow — it sits behind/above a search box eventually, so it must
// be calm, not frantic.

function viewportSize() {
  if (typeof window === 'undefined') return 0;
  return Math.max(
    160,
    Math.min(window.innerWidth * 0.85, window.innerHeight * 0.65, 600),
  );
}

// One pre-rendered glow sprite (white core -> cyan -> transparent),
// same idea as the particle globe's sprite: every node is a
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

type Node = {
  x: number; // px, in canvas coords at the sample size
  y: number;
  vx: number; // px per second
  vy: number;
  r: number; // base core radius, px at a 600px canvas
  phase: number; // pulse phase
  speed: number; // pulse speed, rad/s
  hub: boolean;
};

const NODE_COUNT = 75;
const HUB_FRACTION = 0.11; // ~8 hubs
// Link range, as a fraction of the canvas size — nodes connect when
// they are this close, so the web density is the same on any screen.
const LINK_FRACTION = 0.22;

export default function NeuralNetwork({ dark = false }: { dark?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState(0);
  const darkRef = useRef(dark);
  darkRef.current = dark;
  const spriteRef = useRef<HTMLCanvasElement | null>(null);

  // Nodes are seeded once in a 600px reference square and scaled to
  // the canvas each frame, so a resize keeps the layout proportional
  // instead of re-scattering the field.
  const nodes = useMemo<Node[]>(() => {
    const out: Node[] = [];
    for (let i = 0; i < NODE_COUNT; i++) {
      const hub = i < Math.round(NODE_COUNT * HUB_FRACTION);
      const angle = Math.random() * Math.PI * 2;
      // Slow drift: 6-16 px/s at a 600px canvas — calm, not frantic.
      const speed = 6 + Math.random() * 10;
      out.push({
        x: 30 + Math.random() * 540,
        y: 30 + Math.random() * 540,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        r: hub ? 3.4 + Math.random() * 0.8 : 1.8 + Math.random() * 0.9,
        phase: Math.random() * Math.PI * 2,
        speed: 0.5 + Math.random() * 0.9,
        hub,
      });
    }
    return out;
  }, []);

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
    const sc = size / 600; // node sizes are tuned at a 600px canvas
    const link = size * LINK_FRACTION;
    // Work on a mutable copy of the seeded positions, in canvas px.
    const pts = nodes.map((n) => ({
      ...n,
      x: n.x * sc,
      y: n.y * sc,
      vx: n.vx * sc,
      vy: n.vy * sc,
    }));

    let raf = 0;
    let lastT = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
      lastT = now;
      const t = now / 1000;
      const darkMode = darkRef.current;
      ctx.clearRect(0, 0, size, size);

      // Soft dark stage behind the field so cyan nodes/lines pop —
      // gentle in dark mode, stronger in light mode. Same approach
      // as the particle globe: a wide radial falloff, never a disc.
      const vigR = size * 0.62;
      const vig = ctx.createRadialGradient(cx, cy, 0, cx, cy, vigR);
      const vigMax = darkMode ? 70 : 120;
      vig.addColorStop(0, `rgba(2,10,18,${vigMax / 255})`);
      vig.addColorStop(0.6, `rgba(2,10,18,${((vigMax * 0.4) | 0) / 255})`);
      vig.addColorStop(1, 'rgba(2,10,18,0)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, size, size);

      // Move the nodes, bouncing gently off the edges.
      const margin = 12 * sc;
      for (const p of pts) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.x < margin) {
          p.x = margin;
          p.vx = Math.abs(p.vx);
        } else if (p.x > size - margin) {
          p.x = size - margin;
          p.vx = -Math.abs(p.vx);
        }
        if (p.y < margin) {
          p.y = margin;
          p.vy = Math.abs(p.vy);
        } else if (p.y > size - margin) {
          p.y = size - margin;
          p.vy = -Math.abs(p.vy);
        }
      }

      ctx.globalCompositeOperation = darkMode ? 'lighter' : 'source-over';

      // ── Links: thin cyan lines between nodes in range. Alpha
      // ramps with closeness, so a line fades in as two nodes meet
      // and fades out as they drift apart.
      const lineAlphaMax = darkMode ? 0.32 : 0.38;
      ctx.lineCap = 'round';
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const a = pts[i];
          const b = pts[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d2 = dx * dx + dy * dy;
          if (d2 >= link * link) continue;
          const d = Math.sqrt(d2);
          const alpha = (1 - d / link) * lineAlphaMax;
          if (alpha <= 0.02) continue;
          ctx.strokeStyle = `rgba(34,211,238,${alpha.toFixed(3)})`;
          ctx.lineWidth = Math.max(0.6, 0.9 * sc);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }

      // ── Nodes: pulsing glow dots. Hubs are larger, brighter, and
      // carry a soft halo so they read as anchor points in the web.
      for (const p of pts) {
        const pulse = 0.5 + 0.5 * Math.sin(t * p.speed + p.phase);
        const r = p.r * sc * (1 + 0.28 * pulse);
        const alpha = (p.hub ? 0.85 : 0.7) + 0.3 * pulse;
        if (p.hub) {
          const halo = r * 3.2;
          ctx.globalAlpha = 0.16;
          ctx.drawImage(sprite, p.x - halo, p.y - halo, halo * 2, halo * 2);
        }
        const w = r * 2;
        ctx.globalAlpha = Math.min(1, alpha);
        ctx.drawImage(sprite, p.x - w / 2, p.y - w / 2, w, w);
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [size, nodes]);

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
