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
// wanted." This is the Vercel-style edge network globe — 10 edge
// regions (airport codes) with spinning 3D pyramid markers and live
// traffic stats on the arcs. Copied verbatim from the cobe repo
// (website/app/showcases-data.ts): the marker locations, the arc
// endpoints, the traffic values, and the config below. The only
// changes are the dark-mode colours (the demo is light-mode only;
// dark mode inverts the pyramids/labels/arcs so they read on the
// dark background) and the drag/auto-rotate that Orion already had.
const CDN_MARKERS = [
  { id: 'cdn-iad', location: [38.95, -77.45] as [number, number], region: 'iad1' },
  { id: 'cdn-sfo', location: [37.62, -122.38] as [number, number], region: 'sfo1' },
  { id: 'cdn-cdg', location: [49.01, 2.55] as [number, number], region: 'cdg1' },
  { id: 'cdn-hnd', location: [35.55, 139.78] as [number, number], region: 'hnd1' },
  { id: 'cdn-syd', location: [-33.95, 151.18] as [number, number], region: 'syd1' },
  { id: 'cdn-gru', location: [-23.43, -46.47] as [number, number], region: 'gru1' },
  { id: 'cdn-sin', location: [1.36, 103.99] as [number, number], region: 'sin1' },
  { id: 'cdn-arn', location: [59.65, 17.93] as [number, number], region: 'arn1' },
  { id: 'cdn-dub', location: [53.43, -6.25] as [number, number], region: 'dub1' },
  { id: 'cdn-bom', location: [19.09, 72.87] as [number, number], region: 'bom1' },
];

const CDN_ARCS = [
  { id: 'cdn-arc-1', from: [38.95, -77.45] as [number, number], to: [49.01, 2.55] as [number, number], traffic: '2.4 TB/s' },
  { id: 'cdn-arc-2', from: [37.62, -122.38] as [number, number], to: [35.55, 139.78] as [number, number], traffic: '1.8 TB/s' },
  { id: 'cdn-arc-3', from: [49.01, 2.55] as [number, number], to: [1.36, 103.99] as [number, number], traffic: '1.2 TB/s' },
  { id: 'cdn-arc-4', from: [38.95, -77.45] as [number, number], to: [-23.43, -46.47] as [number, number], traffic: '890 GB/s' },
  { id: 'cdn-arc-5', from: [35.55, 139.78] as [number, number], to: [-33.95, 151.18] as [number, number], traffic: '720 GB/s' },
  { id: 'cdn-arc-6', from: [49.01, 2.55] as [number, number], to: [19.09, 72.87] as [number, number], traffic: '650 GB/s' },
];

// Pyramid face transforms (from the cobe demo's globals.css). Each
// face is a triangle; the four together form a spinning 3D pyramid
// that sits on the marker. The face shades give it depth — dark
// shades in light mode (black pyramid), light shades in dark mode
// (white pyramid), so it reads on either background.
const PYRAMID_FACES = [
  { transform: 'rotateY(0deg) translateZ(4px) rotateX(19.5deg)', light: '#111', dark: '#eee' },
  { transform: 'rotateY(120deg) translateZ(4px) rotateX(19.5deg)', light: '#333', dark: '#ddd' },
  { transform: 'rotateY(240deg) translateZ(4px) rotateX(19.5deg)', light: '#555', dark: '#bbb' },
  { transform: 'rotateX(-90deg) rotateZ(60deg) translateY(4px)', light: '#222', dark: '#eee' },
];

function Globe({ dark = false, showArcs = false }: { dark?: boolean; showArcs?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState(0);
  // The cobe instance, so the arcs can be toggled live without
  // recreating the globe (see the showArcs effect below).
  const globeRef = useRef<ReturnType<typeof createGlobe> | null>(null);
  // Latest showArcs for the creation effect (which does not list it
  // as a dep — the globe must not rebuild when the arcs toggle).
  const showArcsRef = useRef(showArcs);
  showArcsRef.current = showArcs;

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
    if (!canvasRef?.current || size <= 0) return;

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
      // CDN demo: black markers/arcs in light mode. Dark mode inverts
      // them to white so they read on the dark background. The
      // markers are small dots (size 0.012) sitting under the HTML
      // pyramids; the pyramids are the visible markers.
      markerColor: dark ? [1, 1, 1] : [0, 0, 0],
      // Dark mode: NO ring (Justin's 2026-12-01 request — get rid of
      // the cyan blue ring around the globe). The glow colour is the
      // halo ring cobe draws around the sphere; black is invisible
      // against the near-black dark background, so the ring is gone.
      // Light mode uses the CDN demo's warm off-white glow
      // [0.94, 0.93, 0.91], but the clipPath below cuts the halo off
      // anyway, so no ring shows there either.
      glowColor: dark ? [0, 0, 0] : [0.94, 0.93, 0.91],
      // CDN markers: the 10 edge regions, each with an id so the HTML
      // pyramid + label can anchor to it (CSS Anchor Positioning).
      // markerSize 0.012 and markerElevation 0.02 are the CDN demo's.
      markers: CDN_MARKERS.map((m) => ({
        location: m.location,
        size: 0.012,
        id: m.id,
      })),
      // CDN arcs: the 6 traffic arcs, each with an id so the HTML
      // traffic label can anchor to it. arcWidth 0.5, arcHeight 0.25
      // are the CDN demo's. The arcs are only passed when showArcs is
      // on (Justin's 2026-12-02 request: home idle shows the globe
      // with no arcs; they appear when a search starts). The
      // showArcs effect below toggles them live afterwards.
      arcs: showArcsRef.current
        ? CDN_ARCS.map((a) => ({
            from: a.from,
            to: a.to,
            id: a.id,
          }))
        : [],
      // Arc lines are cyan in BOTH modes (Justin's 2026-12-01 request).
      // Cyan #22D3EE = [0.13, 0.83, 0.93]. (The CDN demo used black
      // arcs in light mode / white in dark mode.)
      arcColor: [0.13, 0.83, 0.93],
      arcWidth: 0.5,
      arcHeight: 0.25,
      markerElevation: 0.02,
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
    globeRef.current = globe;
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
      raf = requestAnimationFrame(animate);
    };
    raf = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(raf);
      globeRef.current = null;
      globe.destroy();
    };
  }, [size, dark]);

  // Toggle the arcs live when a search starts/stops (Justin's
  // 2026-12-02 request): home idle shows the globe with no arcs; when
  // the user hits search the arcs appear and animate. cobe v2's
  // update() takes Partial<COBEOptions> and re-uploads the arc buffer
  // (an empty array draws none), so this does NOT recreate the globe
  // — the rotation keeps going uninterrupted.
  useEffect(() => {
    globeRef.current?.update({
      arcs: showArcs
        ? CDN_ARCS.map((a) => ({ from: a.from, to: a.to, id: a.id }))
        : [],
    });
  }, [showArcs]);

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
        // NOTE: no overflow-hidden and no clipPath here. The CDN
        // labels (pyramids + region codes + traffic) are children of
        // this wrapper and extend ~33px above their markers; a clip
        // would cut them off near the top of the sphere. The ring
        // removal lives on the inner div below instead, so the labels
        // are never clipped.
      }}
    >
      {/* Pyramid spin keyframes (from the cobe CDN demo). The style
          tag lives here so the globe stays self-contained. */}
      <style>{`@keyframes cdn-pyramid-spin { 0% { transform: rotateX(20deg) rotateY(0deg); } 100% { transform: rotateX(20deg) rotateY(360deg); } }`}</style>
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
      </div>
      {/* CDN edge markers: a spinning 3D pyramid + the region code
          (e.g. "iad1"), anchored to the cobe marker via CSS Anchor
          Positioning (--cobe-{id}). The opacity/blur follow
          --cobe-visible-{id}, so a marker fades out as it rotates
          behind the globe instead of popping. pointer-events none so
          the labels never block a thumb drag. */}
      {CDN_MARKERS.map((m) => (
        <div
          key={m.id}
          style={{
            position: 'absolute',
            bottom: 'anchor(top)',
            left: 'anchor(center)',
            translate: '-50% 0',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 6,
            transition: 'opacity 0.3s, filter 0.3s',
            pointerEvents: 'none',
            positionAnchor: `--cobe-${m.id}`,
            opacity: `var(--cobe-visible-${m.id}, 0)`,
            filter: `blur(calc((1 - var(--cobe-visible-${m.id}, 0)) * 8px))`,
          } as React.CSSProperties}
        >
          <div
            style={{
              width: 12,
              height: 12,
              position: 'relative',
              transformStyle: 'preserve-3d',
              animation: 'cdn-pyramid-spin 4s linear infinite',
            }}
          >
            {PYRAMID_FACES.map((f, i) => (
              <div
                key={i}
                style={{
                  position: 'absolute',
                  left: -0.5,
                  top: 0,
                  width: 0,
                  height: 0,
                  borderLeft: '6.5px solid transparent',
                  borderRight: '6.5px solid transparent',
                  borderBottom: `13px solid ${dark ? f.dark : f.light}`,
                  transformOrigin: 'center bottom',
                  transform: f.transform,
                }}
              />
            ))}
          </div>
          <span
            style={{
              fontFamily: 'monospace',
              fontSize: '0.55rem',
              color: dark ? '#fff' : '#000',
              background: dark ? '#111' : '#fff',
              padding: '2px 6px',
              borderRadius: 3,
              letterSpacing: '0.05em',
              whiteSpace: 'nowrap',
              boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
            }}
          >
            {m.region}
          </span>
        </div>
      ))}
      {/* CDN arc traffic labels (e.g. "2.4 TB/s"), anchored to the
          arc midpoint via --cobe-arc-{id}. Same fade/blur as the
          markers, so a label fades as its arc rotates behind the
          globe. Black pill in light mode (as in the demo), white
          pill in dark mode so it reads on the dark background.
          Only rendered while the arcs are on (Justin's 2026-12-02
          request) — when the arcs are hidden their labels hide too. */}
      {showArcs &&
        CDN_ARCS.map((a) => (
          <div
            key={a.id}
            style={{
              position: 'absolute',
              bottom: 'anchor(top)',
              left: 'anchor(center)',
              translate: '-50% 0',
              fontFamily: 'monospace',
              fontSize: '0.5rem',
              color: dark ? '#000' : '#fff',
              background: dark ? '#fff' : '#000',
              padding: '3px 8px',
              borderRadius: 4,
              whiteSpace: 'nowrap',
              transition: 'opacity 0.3s, filter 0.3s',
              pointerEvents: 'none',
              positionAnchor: `--cobe-arc-${a.id}`,
              opacity: `var(--cobe-visible-arc-${a.id}, 0)`,
              filter: `blur(calc((1 - var(--cobe-visible-arc-${a.id}, 0)) * 8px))`,
            } as React.CSSProperties}
          >
            {a.traffic}
          </div>
        ))}
    </div>
  );
}

export default Globe;
