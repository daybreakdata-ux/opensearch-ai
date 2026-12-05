'use client'

import createGlobe from 'cobe';

import React, { useEffect, useRef, useState } from 'react';

// The globe is sized from the viewport, not the layout around it.
// It is BIGGER now (Justin's 2026-12-01 request — "make the globe
// bigger in both modes"): about 85% of the screen width in portrait,
// capped by viewport height in landscape and by 600px on desktop.
// It used to be ~2/3 width capped at 460px (an accent after it
// dominated at full width / 720px), and that read too small once the
// light-mode gradient was deleted — the globe is the star now.
function viewportGlobeSize() {
  if (typeof window === 'undefined') return 0;
  return Math.max(
    160,
    Math.min(window.innerWidth * 0.85, window.innerHeight * 0.65, 600),
  );
}

// ── CDN showcase (cobe.vercel.app, slide 2 of 13, "▲ CDN") ──────────
// Justin's 2026-12-01 screenshot: "Look at this globe, it's what I
// wanted." This is the Vercel-style edge network globe — the 6 traffic
// arcs between the edge regions, in cyan. The arcs are ALWAYS on now
// (Justin's 2026-12-04 request — "put the arcs back on the globe all
// the time"). The small icons are GONE (same request — "remove the
// small icons on the globe"): the CDN demo's spinning 3D pyramid
// markers, region-code labels, and arc traffic labels ("2.4 TB/s")
// were all removed, along with the marker dots in the cobe config.
// What is left is the wireframe globe and the cyan arcs — nothing
// else floating on it.
const CDN_ARCS = [
  { id: 'cdn-arc-1', from: [38.95, -77.45] as [number, number], to: [49.01, 2.55] as [number, number] },
  { id: 'cdn-arc-2', from: [37.62, -122.38] as [number, number], to: [35.55, 139.78] as [number, number] },
  { id: 'cdn-arc-3', from: [49.01, 2.55] as [number, number], to: [1.36, 103.99] as [number, number] },
  { id: 'cdn-arc-4', from: [38.95, -77.45] as [number, number], to: [-23.43, -46.47] as [number, number] },
  { id: 'cdn-arc-5', from: [35.55, 139.78] as [number, number], to: [-33.95, 151.18] as [number, number] },
  { id: 'cdn-arc-6', from: [49.01, 2.55] as [number, number], to: [19.09, 72.87] as [number, number] },
];

// ── Moving pulses on the arcs ──────────────────────────────────────
// Justin's 2026-12-05 request — "I want the arcs to be moving."
// The arcs are static lines in cobe, and cobe has no way to animate
// anything along them: markers sit on the surface (radius 0.8 +
// markerElevation), below the arc, and the arc height itself is tied
// to markerElevation, so a marker can never ride the arc. So the
// pulses are glowing dots drawn on a transparent 2D canvas layered
// over the globe, using cobe's own math (read from
// node_modules/cobe/dist/index.esm.js) so they land exactly on the
// arcs:
//  - lat/lng -> unit vector: U([lat,lng]) =
//    [-cos(lat)cos(lng-180), sin(lat), cos(lat)sin(lng-180)]
//  - arc curve: quadratic Bezier from d = from*(0.8+markerElev)
//    through control o = midDir*(0.8+arcHeight+markerElev) to
//    e = to*(0.8+markerElev), midDir = normalize(from+to)
//    (arc vertex shader: F = (1-t)^2 d + 2(1-t)t o + t^2 e)
//  - rotation: the same matrix cobe applies (arc/marker shaders):
//    x' = cos(phi)x + sin(phi)z
//    y' = sin(phi)sin(theta)x + cos(theta)y - cos(phi)sin(theta)z
//    z' = -sin(phi)cos(theta)x + sin(theta)y + cos(phi)cos(theta)z
//  - screen (square canvas, scale 1, offset 0): css px =
//    ((x+1)/2*size, (1-y)/2*size)
//  - visible when q.z >= 0 (front) or outside the globe's
//    silhouette (hypot(x,y) >= 0.8) — same rule as cobe's arc
//    fragment shader (discards s<0 && t<.8).
// Verified numerically (node /tmp/pulse-math-test.mjs): endpoints
// and midpoints match cobe's own X() midpoint formula, and the
// rotation matches cobe's O().
const MARKER_ELEVATION = 0.02;
const ARC_HEIGHT = 0.25;
const GLOBE_RADIUS = 0.8; // cobe's ee

type Vec3 = [number, number, number];

function latLngToVec(lat: number, lng: number): Vec3 {
  const r = (lat * Math.PI) / 180;
  const a = (lng * Math.PI) / 180 - Math.PI;
  return [-Math.cos(r) * Math.cos(a), Math.sin(r), Math.cos(r) * Math.sin(a)];
}

// The arc's Bezier control vectors, precomputed once (the arcs never
// change). d/e are the endpoints at the base radius, o is the control
// point at the arc-height radius.
function arcVectors(from: [number, number], to: [number, number]) {
  const f = latLngToVec(from[0], from[1]);
  const t = latLngToVec(to[0], to[1]);
  const baseR = GLOBE_RADIUS + MARKER_ELEVATION;
  const ctrlR = GLOBE_RADIUS + ARC_HEIGHT + MARKER_ELEVATION;
  const d: Vec3 = [f[0] * baseR, f[1] * baseR, f[2] * baseR];
  const e: Vec3 = [t[0] * baseR, t[1] * baseR, t[2] * baseR];
  const sx = f[0] + t[0];
  const sy = f[1] + t[1];
  const sz = f[2] + t[2];
  const len = Math.hypot(sx, sy, sz);
  // Antipodal fallback (cobe uses (0,1,0)); none of our arcs are
  // antipodal, this is just so the math never divides by zero.
  const mid: Vec3 = len > 1e-3 ? [sx / len, sy / len, sz / len] : [0, 1, 0];
  const o: Vec3 = [mid[0] * ctrlR, mid[1] * ctrlR, mid[2] * ctrlR];
  return { d, o, e };
}
const ARC_VECTORS = CDN_ARCS.map((a) => arcVectors(a.from, a.to));

function arcPointAt(v: { d: Vec3; o: Vec3; e: Vec3 }, t: number): Vec3 {
  const u = 1 - t;
  return [
    u * u * v.d[0] + 2 * u * t * v.o[0] + t * t * v.e[0],
    u * u * v.d[1] + 2 * u * t * v.o[1] + t * t * v.e[1],
    u * u * v.d[2] + 2 * u * t * v.o[2] + t * t * v.e[2],
  ];
}

function rotateVec(v: Vec3, phi: number, theta: number): Vec3 {
  const c = Math.cos(theta);
  const d = Math.cos(phi);
  const e = Math.sin(theta);
  const f = Math.sin(phi);
  return [
    d * v[0] + f * v[2],
    f * e * v[0] + c * v[1] - d * e * v[2],
    -f * c * v[0] + e * v[1] + d * c * v[2],
  ];
}

// One pulse per arc, staggered so they don't move in lockstep.
// A full trip along an arc takes PULSE_MS.
const PULSE_MS = 3000;
const PULSE_OFFSETS = [0, 0.37, 0.13, 0.61, 0.29, 0.83];

// The pulse sprite: a soft glowing dot (white core, cyan halo) drawn
// once and stamped with drawImage each frame — much cheaper than a
// fresh radial gradient per dot per frame.
function makePulseSprite(): HTMLCanvasElement {
  const s = document.createElement('canvas');
  s.width = 64;
  s.height = 64;
  const c = s.getContext('2d');
  if (c) {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.3, 'rgba(34,211,238,0.95)');
    g.addColorStop(1, 'rgba(34,211,238,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  }
  return s;
}

function drawPulses(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLCanvasElement,
  size: number,
  phi: number,
  theta: number,
  now: number,
) {
  ctx.clearRect(0, 0, size, size);
  for (let i = 0; i < ARC_VECTORS.length; i++) {
    const phase = ((((now / PULSE_MS) + PULSE_OFFSETS[i]) % 1) + 1) % 1;
    // Head dot + two trailing dots (a short comet tail).
    const dots = [
      { t: phase, r: Math.max(3, size * 0.013), a: 1 },
      { t: phase - 0.045, r: Math.max(2, size * 0.009), a: 0.55 },
      { t: phase - 0.09, r: Math.max(1.5, size * 0.006), a: 0.3 },
    ];
    for (const dot of dots) {
      if (dot.t < 0) continue;
      const p = arcPointAt(ARC_VECTORS[i], dot.t);
      const q = rotateVec(p, phi, theta);
      const radial = Math.hypot(q[0], q[1]);
      // Behind the globe and inside the disc: cobe doesn't draw the
      // arc there either, so neither do we.
      if (q[2] < 0 && radial < GLOBE_RADIUS) continue;
      // Soft fade as the dot rounds the limb, instead of popping.
      const fade = Math.min(1, Math.max(0, (q[2] + 0.25) / 0.5));
      if (fade <= 0) continue;
      const x = ((q[0] + 1) / 2) * size;
      const y = ((1 - q[1]) / 2) * size;
      ctx.globalAlpha = dot.a * fade;
      const r = dot.r;
      ctx.drawImage(sprite, x - r, y - r, r * 2, r * 2);
    }
  }
  ctx.globalAlpha = 1;
}

function Globe({ dark = false }: { dark?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState(0);

  // Drag-to-rotate state (Justin's 2026-12-01 request — the globe
  // should react when you drag it with your thumb). These are refs
  // (not state) so the animation loop can read them every frame
  // without re-rendering. phi/theta are the rotation angles; the
  // velocity gives the globe inertia after you let go, decaying back
  // to the steady auto-rotate.
  const phiRef = useRef(0);
  const thetaRef = useRef(0.2);
  const isDraggingRef = useRef(false);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const velocityRef = useRef<{ phi: number; theta: number }>({ phi: 0, theta: 0 });

  // Re-measure on any resize (including rotating the phone). The globe is
  // rebuilt from the measured size, so it can never get stuck at a stale
  // viewport size.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      const next = viewportGlobeSize();
      // Debounce: rotations fire a burst of resizes; rebuild once it settles.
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
    if (!canvasRef?.current || !overlayRef?.current || size <= 0) return;

    // The pulse overlay: same 2x backing store as the globe canvas
    // (devicePixelRatio 2); the animate loop draws in CSS pixels.
    const overlay = overlayRef.current;
    const octx = overlay.getContext('2d');
    const sprite = makePulseSprite();
    overlay.width = size * 2;
    overlay.height = size * 2;

    const globe = createGlobe(canvasRef.current, {
      devicePixelRatio: 2,
      width: size * 2,
      height: size * 2,
      phi: 0,
      // A slight tilt (the cobe CDN demo uses 0.2) so the globe reads
      // as a 3D sphere, not a flat disc — you see the top curving away.
      theta: 0.2,
      dark: dark ? 1 : 0,
      // CDN demo values: diffuse 1.5, mapBrightness 10 (the dots
      // render bright relative to the ocean, so the wireframe
      // dominates and the sphere reads as a see-through 3D globe
      // instead of a solid ball).
      diffuse: 1.5,
      mapSamples: 16000,
      mapBrightness: 10,
      baseColor: [1, 1, 1],
      // No markers (Justin's 2026-12-04 request — the small icons are
      // gone). The globe is just the wireframe dots and the arcs.
      // markerColor is still required by cobe's COBEOptions type
      // even with no markers, so it stays (it draws nothing when
      // markers is empty).
      markerColor: dark ? [1, 1, 1] : [0, 0, 0],
      markers: [],
      // Dark mode: NO ring (Justin's 2026-12-01 request — get rid of
      // the cyan blue ring around the globe). The glow colour is the
      // halo ring cobe draws around the sphere; black is invisible
      // against the near-black dark background, so the ring is gone.
      // Light mode uses the CDN demo's warm off-white glow
      // [0.94, 0.93, 0.91], but the clipPath below cuts the halo off
      // anyway, so no ring shows there either.
      glowColor: dark ? [0, 0, 0] : [0.94, 0.93, 0.91],
      // CDN arcs: the 6 traffic arcs. They are ALWAYS on now
      // (Justin's 2026-12-04 request — "put the arcs back on the
      // globe all the time"). arcWidth 0.5, arcHeight 0.25 are the
      // CDN demo's.
      arcs: CDN_ARCS.map((a) => ({
        from: a.from,
        to: a.to,
        id: a.id,
      })),
      // Arc lines are cyan in BOTH modes (Justin's 2026-12-01 request).
      // Cyan #22D3EE = [0.13, 0.83, 0.93]. (The CDN demo used black
      // arcs in light mode / white in dark mode.)
      arcColor: [0.13, 0.83, 0.93],
      arcWidth: 0.5,
      arcHeight: ARC_HEIGHT,
      markerElevation: MARKER_ELEVATION,
      scale: 1,
      // Opacity 0.7 in BOTH modes (the CDN demo's value). Dark mode
      // used to be 0.2, but the gradient showed through the dark
      // globe a lot and looked silly (Justin's 2026-12-01 report) —
      // at 0.2 the ocean disc is 80% transparent, so the bright
      // gradient bled through the globe. At 0.7 the ocean is mostly
      // opaque, so the gradient stays behind the globe where it
      // belongs, while the bright wireframe dots (mapBrightness 10)
      // still give the see-through 3D read. Light mode was already
      // 0.7 (the CDN demo's value).
      opacity: 0.7,
      // NOTE: cobe v2 (2.0.1) has NO onRender option — that was v1.
      // Rotation is driven by globe.update() in the animation loop
      // below, which is the v2 pattern from cobe.vercel.app.
    });

    // Animation loop (cobe v2 pattern from cobe.vercel.app): every
    // frame, advance phi (auto-rotate + drag inertia) and push the
    // angles to the globe with update(). While dragging, the pointer
    // handlers below own phi/theta directly and this loop just
    // reports them; when you let go, the leftover flick velocity
    // decays back to the steady auto-rotate.
    let raf = 0;
    const animate = () => {
      if (!isDraggingRef.current) {
        phiRef.current += 0.0035 + velocityRef.current.phi;
        thetaRef.current += velocityRef.current.theta;
        velocityRef.current.phi *= 0.95;
        velocityRef.current.theta *= 0.95;
        // Keep the tilt in a sane range so the globe never flips
        // upside down from a hard flick.
        thetaRef.current = Math.max(-1, Math.min(1, thetaRef.current));
      }
      globe.update({ phi: phiRef.current, theta: thetaRef.current });
      // Moving pulses on the arcs (Justin's 2026-12-05 request).
      // Same angles as the globe, so the dots track the arcs exactly
      // through auto-rotate and drags.
      if (octx) {
        octx.setTransform(2, 0, 0, 2, 0, 0);
        drawPulses(octx, sprite, size, phiRef.current, thetaRef.current, performance.now());
      }
      raf = requestAnimationFrame(animate);
    };
    raf = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(raf);
      globe.destroy();
    };
  }, [size, dark]);

  // Drag to rotate (Justin's 2026-12-01 request — the globe should
  // react when you drag it with your thumb). Pointer events cover
  // touch and mouse with one set of handlers. Dragging horizontally
  // spins the globe (phi), dragging vertically tilts it (theta).
  // Direction: dPhi = +dx, so swiping right rotates the globe the
  // same way your thumb moves (Justin's 2026-12-01 report — the
  // response was backwards with -dx; flipping the sign fixed it).
  // On release the globe keeps a little flick velocity that decays
  // in the animation loop above, then settles back to the steady
  // auto-rotate.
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
        // touchAction none so a thumb drag rotates the globe instead
        // of scrolling the page; grab cursor signals it is draggable.
        touchAction: 'none',
        cursor: 'grab',
        // NOTE: no overflow-hidden and no clipPath here (it used to
        // protect the marker labels, which are gone now). The ring
        // removal lives on the inner div below.
      }}
    >
      {/* Inner div: the canvas only. Light mode clips to the
          sphere's circle so the glowing halo (cobe's glowColor ring)
          outside the sphere is cut off, and the drop shadow follows
          the clipped circular shape. Dark mode gets no clip or
          shadow (the ring is already gone — glowColor is black in
          dark mode — and a shadow would muddy the dark gradient).
          Cobe's sphere radius is 0.8 of the half-width, i.e. 40% of
          the full width, so a 40% circle matches it. */}
      <div
        style={{
          width: '100%',
          height: '100%',
          overflow: 'hidden',
          clipPath: dark ? undefined : 'circle(40% at 50% 50%)',
          filter: dark ? undefined : 'drop-shadow(0 16px 32px rgba(0, 0, 0, 0.35))',
        }}
      >
        <canvas
          ref={canvasRef}
          style={{
            width: '100%',
            height: '100%',
            aspectRatio: 1,
          }}
        />
        {/* Moving pulses on the arcs (Justin's 2026-12-05 request —
            "I want the arcs to be moving"). A transparent 2D canvas
            over the globe; pointer-events none so drags still reach
            the globe. It lives inside this clipped div so light mode
            clips it to the sphere's circle exactly like the globe
            canvas. */}
        <canvas
          ref={overlayRef}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
          }}
        />
      </div>
      {/* No icons on the globe (Justin's 2026-12-04 request —
          "remove the small icons on the globe"). The pyramids, region
          codes, and arc traffic labels are gone; the globe is just
          the wireframe dots, the cyan arcs, and the pulses riding
          them. */}
    </div>
  );
}

export default Globe;
