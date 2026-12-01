'use client'

import createGlobe from 'cobe';

import React, { useEffect, useRef, useState } from 'react';

// The globe is sized from the viewport, not the layout around it.
// It is deliberately SMALL now — about two-thirds of the screen width
// in portrait, capped by viewport height in landscape and by 460px on
// desktop. It used to be a full screen width (capped at 720px) and it
// dominated the home page like a sore thumb (Justin's 2026-12-01
// request — "make it look awesome"). A smaller globe is an accent;
// the gradient is the star.
function viewportGlobeSize() {
  if (typeof window === 'undefined') return 0;
  return Math.max(
    160,
    Math.min(window.innerWidth * 0.66, window.innerHeight * 0.52, 460),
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
      // The globe is a SMALL, delicate wireframe accent now (Justin's
      // 2026-12-01 request — it "stuck out like a sore thumb" on both
      // pages). Two things made it dominate: it was full screen width,
      // and it rendered as a big solid ball, because the sphere covers
      // the gradient. Fixes: the size is ~2/3 of the screen width (see
      // viewportGlobeSize), and the opacity is low in both modes so the
      // sphere turns semi-transparent and the gradient shows through
      // it. The ring is a muted cyan/slate, not a blazing white or
      // harsh black halo — cobe adds the halo at full strength
      // regardless of opacity, so the glow colour itself has to be
      // soft. How cobe renders it (read the source,
      // node_modules/cobe/dist/index.esm.js): colour = baseColor * W,
      // where W is bright on the land dots and dim on the ocean when
      // cobe `dark` is 1, and the reverse when 0; the whole globe is
      // scaled by (1+opacity)/2.
      // - Dark mode: cobe dark=1, base white, opacity 0.2. The ocean
      //   sits at ~0.06 grey and the disc is 60% transparent, so it
      //   reads as a soft dark wash over the gradient, not a black
      //   ball; the land dots render at ~60% white and the ring is a
      //   muted teal-cyan.
      // - Light mode: cobe dark=0, base white, opacity 0.3. The ocean
      //   is white at 65% alpha so the pastel gradient shows through
      //   it; the land dots render dark grey and the ring is a muted
      //   slate-cyan, softer than black.
      // This REPLACES the 2026-12-01 globe swap (which inverted the
      // cobe dark flag) — the wireframe sets each mode explicitly.
      // The centre logo is GONE (Justin's 2026-12-01 request — it
      // looked silly in the middle of the globe).
      mapBrightness: 6,
      baseColor: [1, 1, 1],
      markerColor: dark ? [0.12, 0.55, 0.65] : [0.35, 0.5, 0.6],
      glowColor: dark ? [0.12, 0.55, 0.65] : [0.35, 0.5, 0.6],
      markers: [
        // longitude latitude
        { location: [37.7595, -122.4367], size: 0.03 },
        { location: [40.7128, -74.006], size: 0.1 },
      ],
      scale: 1,
      opacity: dark ? 0.2 : 0.3,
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
      style={{
        width: size || '100vw',
        height: size || '100vw',
        // Light mode only: clip to the sphere's circle so the glowing
        // halo (cobe's glowColor ring) outside the sphere is cut off —
        // Justin wants no ring around the light-mode globe (he likes
        // the dark-mode ring, so dark mode keeps the halo). Cobe's
        // sphere radius is 0.8 of the half-width, i.e. 40% of the full
        // width, so a 40% circle matches it; the dots and markers are
        // all inside the sphere, so only the halo is removed.
        clipPath: dark ? undefined : 'circle(40% at 50% 50%)',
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
  );
}

export default Globe;
