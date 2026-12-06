'use client';

import React, { useEffect, useRef } from 'react';

// ── Logo3D — the Orion logo as a real 3D element (test page only) ───
// Justin's 2026-12-06 request: build the three-bar Orion mark as a
// real 3D element (not a flat image) so he can decide whether it
// replaces the globe on the home page. Viewed from the LEFT — the
// extrusion faces the opposite way from the image render (which was
// viewed from the right).
//
// Geometry: the three bars are the exact polygons from
// app/assets/logo.svg (viewBox 0 0 93 132), extruded along Z by 20
// logo units. Each bar is a prism: front face (the polygon at z=0),
// back face (z=-DEPTH), and one side quad per edge. Faces are
// flat-shaded from a front-right-top light, painter's-sorted, and
// back-face culled — the same real-time 3D projection approach as
// the /test page's other canvas renderers, no new dependency.
//
// Viewing angle (verified with a Python replica of this exact math
// before building): rotating +30deg around Y shows the extrusion on
// the LEFT side of each bar (the left view); -30deg shows it on the
// right. The default is +30deg, and the logo sways gently around it
// (22-38deg) so it stays left-facing. Drag to rotate freely; the
// drag offset eases back to the sway when released.

type Vec3 = [number, number, number];

const BARS: [number, number][][] = [
  [[0, 52], [22, 31], [22, 98], [0, 119]],
  [[37, 21], [59, 0], [59, 113], [37, 132]],
  [[73, 35], [93, 52], [93, 91], [73, 108]],
];
const CYAN: [number, number, number] = [34, 211, 238];
// Shallow extrusion: the bars are only 14-15 units apart, so a
// deep extrusion fills the gaps when the logo turns and the three
// bars merge into one blob (Justin's 2026-12-06 "No good" — his
// phone showed a single merged mass). At depth 10 the gap stays
// open across the whole sway (22-38deg), verified with a Python
// replica of this exact math before rebuilding.
const DEPTH = 10;
const CX = 46.5;
const CY = 66;
// Light from front-right-top, so the front faces stay bright cyan
// when viewed from the left and the left side faces read darker.
const LIGHT: Vec3 = [0.25, -0.35, 0.9];
const BASE_RY = (30 * Math.PI) / 180;
const BASE_RX = (-8 * Math.PI) / 180;
const SWAY_AMP = (8 * Math.PI) / 180;
const SWAY_PERIOD_MS = 6000;

function viewportLogoSize() {
  if (typeof window === 'undefined') return 0;
  return Math.max(
    160,
    Math.min(window.innerWidth * 0.85, window.innerHeight * 0.65, 600),
  );
}

function rotY(p: Vec3, th: number): Vec3 {
  const [x, y, z] = p;
  const c = Math.cos(th);
  const s = Math.sin(th);
  return [x * c + z * s, y, -x * s + z * c];
}

function rotX(p: Vec3, th: number): Vec3 {
  const [x, y, z] = p;
  const c = Math.cos(th);
  const s = Math.sin(th);
  return [x, y * c - z * s, y * s + z * c];
}

function faceNormal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const L = Math.hypot(nx, ny, nz) || 1;
  return [nx / L, ny / L, nz / L];
}

function shade(n: Vec3): number {
  const L = Math.hypot(LIGHT[0], LIGHT[1], LIGHT[2]);
  const lx = LIGHT[0] / L;
  const ly = LIGHT[1] / L;
  const lz = LIGHT[2] / L;
  const d = Math.max(0, n[0] * lx + n[1] * ly + n[2] * lz);
  return 0.25 + 0.75 * d;
}

interface Face {
  verts: Vec3[];
}

function buildFaces(): Face[] {
  const faces: Face[] = [];
  for (const bar of BARS) {
    const pts = bar.map(([x, y]) => [x - CX, y - CY] as [number, number]);
    const front: Vec3[] = pts.map(([x, y]) => [x, y, 0]);
    const back: Vec3[] = pts.map(([x, y]) => [x, y, -DEPTH]);
    faces.push({ verts: front });
    faces.push({ verts: back });
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      faces.push({ verts: [front[i], front[j], back[j], back[i]] });
    }
  }
  return faces;
}

export default function Logo3D() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef({
    dragging: false,
    lastX: 0,
    lastY: 0,
    dry: 0,
    drx: 0,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const faces = buildFaces();
    let raf = 0;
    let size = viewportLogoSize();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      size = viewportLogoSize();
      canvas.width = Math.round(size * dpr);
      canvas.height = Math.round(size * dpr);
      canvas.style.width = `${size}px`;
      canvas.style.height = `${size}px`;
    };
    resize();
    window.addEventListener('resize', resize);

    const draw = (now: number) => {
      const drag = dragRef.current;
      // Ease the drag offset back to 0 when not dragging, so the
      // logo settles back into its left-facing sway.
      if (!drag.dragging) {
        drag.dry *= 0.92;
        drag.drx *= 0.92;
        if (Math.abs(drag.dry) < 0.0005) drag.dry = 0;
        if (Math.abs(drag.drx) < 0.0005) drag.drx = 0;
      }
      const sway = SWAY_AMP * Math.sin((now / SWAY_PERIOD_MS) * Math.PI * 2);
      const ry = BASE_RY + sway + drag.dry;
      const rx = BASE_RX + drag.drx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      // Scale: fit the 132-unit-tall logo (plus a margin for the
      // 3D tilt) into ~78% of the canvas.
      const scale = (size * 0.78) / 132;
      const cx = size / 2;
      const cy = size / 2;
      const drawn: { z: number; pts: [number, number][]; b: number }[] = [];
      for (const face of faces) {
        const rv = face.verts.map((v) => rotX(rotY(v, ry), rx));
        const n = faceNormal(rv[0], rv[1], rv[2]);
        if (n[2] <= -0.02) continue; // back-facing
        const b = shade(n);
        const z = rv.reduce((s, v) => s + v[2], 0) / rv.length;
        const pts = rv.map(
          ([x, y]) => [cx + x * scale, cy + y * scale] as [number, number],
        );
        drawn.push({ z, pts, b });
      }
      drawn.sort((a, b) => a.z - b.z); // farthest first
      for (const f of drawn) {
        const [r, g, bl] = CYAN;
        ctx.fillStyle = `rgb(${Math.round(r * f.b)}, ${Math.round(g * f.b)}, ${Math.round(bl * f.b)})`;
        ctx.beginPath();
        ctx.moveTo(f.pts[0][0], f.pts[0][1]);
        for (let i = 1; i < f.pts.length; i++) {
          ctx.lineTo(f.pts[i][0], f.pts[i][1]);
        }
        ctx.closePath();
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    const onPointerDown = (e: PointerEvent) => {
      dragRef.current.dragging = true;
      dragRef.current.lastX = e.clientX;
      dragRef.current.lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag.dragging) return;
      const dx = e.clientX - drag.lastX;
      const dy = e.clientY - drag.lastY;
      drag.lastX = e.clientX;
      drag.lastY = e.clientY;
      drag.dry += dx * 0.005;
      drag.drx += dy * 0.005;
      // Keep the vertical tilt in a sane range.
      drag.drx = Math.max(-0.6, Math.min(0.6, drag.drx));
    };
    const onPointerUp = () => {
      dragRef.current.dragging = false;
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="touch-none select-none"
      aria-label="Orion logo in 3D"
    />
  );
}
