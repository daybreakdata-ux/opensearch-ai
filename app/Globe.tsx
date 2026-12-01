'use client'

import createGlobe from 'cobe';
import logo from './assets/logo.svg';
import Image from 'next/image';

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
      dark: dark ? 1 : 0,
      diffuse: 1.2,
      mapSamples: 16000,
      // WIREFRAME globe (Justin's 2026-12-01 request — the solid globe
      // looked too much like a sticker). How cobe renders it: the colour
      // is baseColor * W, where W is bright on the land dots and dim on
      // the ocean when cobe `dark` is 1, and the other way round when it
      // is 0. So:
      // - Dark mode: cobe dark=1, base white. The ocean sits at ~0.1
      //   grey (nearly the page background — no visible fill) and the
      //   land dots render bright white; the glow is white, so the
      //   outline/ring is white too. White dots + white ring, no fill.
      //   Opacity 1 — the wireframe is crisp on the near-black bg.
      // - Light mode: the opposite — cobe dark=0, base white. The ocean
      //   is bright white and the land dots render dark; the glow and
      //   markers are black. BUT a white sphere does not blend into the
      //   colourful pastel gradient the way a dark sphere blends into
      //   the near-black dark background — it reads as a solid white
      //   sticker (Justin's 2026-12-01 screenshot). So light mode runs
      //   at opacity 0.3: cobe scales the whole globe (sphere + dots)
      //   by (1+opacity)/2, so the sphere turns semi-transparent and
      //   the gradient shows through it, while the black outline halo
      //   is added at full strength and stays crisp. The dots get
      //   fainter too, which is the trade-off — they stay dark grey
      //   and readable.
      // This REPLACES the 2026-12-01 globe swap (which inverted the
      // cobe dark flag) — the wireframe sets each mode explicitly.
      mapBrightness: 6,
      baseColor: [1, 1, 1],
      markerColor: dark ? [1, 1, 1] : [0, 0, 0],
      glowColor: dark ? [1, 1, 1] : [0, 0, 0],
      markers: [
        // longitude latitude
        { location: [37.7595, -122.4367], size: 0.03 },
        { location: [40.7128, -74.006], size: 0.1 },
      ],
      scale: 1,
      opacity: dark ? 1 : 0.3,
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
      {/* The cyan Orion mark sits in the centre of the globe, ON TOP of
          the canvas — not behind it (Justin's 2026-12-01 request). The
          globe spins underneath, so the continents revolve around the
          mark. It is 20% of the globe's width (the container keeps the
          mark's 37:30 aspect ratio), ignores pointer events so it never
          blocks the globe, and sits above the canvas (z-10).
          Uses next/image, not a plain <img>: the logo.svg import is a
          StaticImageData object, and a plain <img src={logo}> rendered
          a broken-image icon (Justin's 2026-12-01 screenshot) —
          next/image is what the header already uses for this same
          import, and it resolves the object to its URL. */}
      <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 aspect-[37/30] w-[20%] -translate-x-1/2 -translate-y-1/2">
        <Image src={logo} alt="Orion" fill className="object-contain" priority />
      </div>
    </div>
  );
}

export default Globe;
