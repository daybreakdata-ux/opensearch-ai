'use client'

import createGlobe from 'cobe';

import React, { useEffect, useRef, useState } from 'react';

// The globe is sized from the viewport, not the layout around it:
// at least a full screen width in portrait, capped by viewport height
// in landscape and by 720px on desktop.
function viewportGlobeSize() {
  if (typeof window === 'undefined') return 0;
  return Math.max(
    200,
    Math.min(window.innerWidth, window.innerHeight * 0.92, 720),
  );
}

function Globe({ dark = false }: { dark?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState(0);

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
    let phi = 0;

    const globe = createGlobe(canvasRef.current, {
      devicePixelRatio: 2,
      width: size * 2,
      height: size * 2,
      phi: 0,
      theta: 0,
      dark: dark ? 0 : 1,
      diffuse: 1.2,
      mapSamples: 16000,
      // The globe itself is white in both modes (Justin's correction
      // 2026-11-30: white globe, not a white disc behind a dark globe).
      // The glow around it is white too (his 2026-11-30 request — the
      // purple glow had to go). The markers are cyan in both modes
      // (his 2026-12-01 request — more cyan in dark mode), and cyan
      // reads on white.
      // SWAPPED (Justin's 2026-12-01 request): dark mode shows the
      // globe light mode used to show, and light mode shows the one
      // dark mode used to show — the cobe `dark` flag, the opacity and
      // the marker shade are all inverted from the app theme.
      mapBrightness: 6,
      baseColor: [1, 1, 1],
      markerColor: dark ? [0.1, 0.8, 1] : [0.13, 0.83, 0.93],
      glowColor: [1, 1, 1],
      markers: [
        // longitude latitude
        { location: [37.7595, -122.4367], size: 0.03 },
        { location: [40.7128, -74.006], size: 0.1 },
      ],
      scale: 1,
      opacity: dark ? 0.5 : 0.75,
      onRender: (state) => {
        // Called on every animation frame.
        // `state` will be an empty object, return updated params.
        state.phi = phi;
        phi += 0.0035;
      },
    });

    return () => {
      globe.destroy();
    };
  }, [size, dark]);

  return (
    <div
      className="relative overflow-hidden"
      style={{ width: size || '100vw', height: size || '100vw' }}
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
  );
}

export default Globe;
