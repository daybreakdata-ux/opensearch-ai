'use client';

import React, { useEffect } from 'react';

const generateRandomKeyframes = (name: string) => {
  const randomPosition = () => `${Math.random() * 100}vw`;
  const randomOffset = () => `${Math.random() * 100}vh`;

  const startEndPosition = `${randomPosition()}, ${randomOffset()}`;
  const midPosition1 = `${randomPosition()}, ${randomOffset()}`;
  const midPosition2 = `${randomPosition()}, ${randomOffset()}`;
  const midPosition3 = `${randomPosition()}, ${randomOffset()}`;

  return `
    @keyframes ${name} {
      0% { transform: translate(${startEndPosition}); }
      25% { transform: translate(${midPosition1}); }
      50% { transform: translate(${midPosition2}); }
      75% { transform: translate(${midPosition3}); }
      100% { transform: translate(${startEndPosition}); }
    }
  `;
};

const Blob: React.FC<{
  color: string;
  className: string;
  animationName: string;
  duration: string;
  initialPosition: string;
}> = ({ color, className, animationName, duration, initialPosition }) => {
  return (
    <div
      className={`blob absolute left-0 top-0 ${className}`}
      style={{
        backgroundColor: color,
        animation: `${animationName} ${duration} infinite ease-in-out`,
        transform: `translate(${initialPosition})`,
      }}
    ></div>
  );
};

// Soft rotating perimeter glow (Justin's 2026-11-30 request): a neon glow
// that hugs the whole edge of the screen, rotates around it, changes
// colors, and fades in and out. It is a conic-gradient ring, masked to a
// border band and softened by the wrapper's blur, so it reads as a diffuse
// neon glow — NOT a crisp line (the sharp ring from the Orion round was
// rejected for exactly that).
// Colors: ONLY the ones from the gradient background (the blob palette —
// blues, purples, teal, cyan). No rainbow (his 2026-11-30 correction).
// Band: 14px, less than half the old 32px (his "at least half as wide").
// Corners: rounded (28px radius), and the thin band + blur lets the glow
// fade into the black instead of a hard 90-degree edge.
// Motion: driven by requestAnimationFrame, not CSS keyframes — the
// @property angle animation did not move at all on his phone, so the
// angle and the opacity pulse are set directly on the element every
// frame. The blobs are NOT shown once settled: on a phone they are
// nearly as wide as the screen, so they washed the whole page instead
// of hugging the edge.
const PerimeterGlow: React.FC = () => {
  const ref = React.useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const el = ref.current;
      if (el) {
        const t = (now - start) / 1000;
        // One full trip around the perimeter every 36 s.
        const angle = ((t / 36) * 360) % 360;
        el.style.setProperty("--glow-angle", `${angle}deg`);
        // Fade in and out over 7 s (opacity 0.35 to 0.8).
        const opacity =
          0.35 + 0.45 * (0.5 + 0.5 * Math.sin((t / 7) * Math.PI * 2));
        el.style.opacity = opacity.toFixed(3);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div
      ref={ref}
      className="absolute inset-0"
      style={{
        background:
          "conic-gradient(from var(--glow-angle, 0deg), #2563eb, #7c3aed, #0e7490, #6d28d9, #0891b2, #4c1d95, #2563eb)",
        // Mask to a rounded border band: only the outer edge shows, the
        // middle stays clear so the answer is readable.
        border: "14px solid transparent",
        borderRadius: "28px",
        WebkitMask:
          "linear-gradient(#fff 0 0) padding-box, linear-gradient(#fff 0 0)",
        WebkitMaskComposite: "xor",
        mask: "linear-gradient(#fff 0 0) padding-box, linear-gradient(#fff 0 0)",
        maskComposite: "exclude",
      }}
    />
  );
};

const Blobs: React.FC<{ dark?: boolean; settled?: boolean }> = ({
  dark = false,
  settled = false,
}) => {
  useEffect(() => {
    const style = document.createElement('style');
    style.innerHTML = `
      ${generateRandomKeyframes('animateBlob1')}
      ${generateRandomKeyframes('animateBlob2')}
      ${generateRandomKeyframes('animateBlob3')}
      ${generateRandomKeyframes('animateBlob4')}
      ${generateRandomKeyframes('animateBlob5')}
    `;
    document.head.appendChild(style);

    return () => {
      document.head.removeChild(style);
    };
  }, []);

  const randomPosition = () =>
    `${Math.random() * 100}vw, ${Math.random() * 100}vh`;

  // Light mode: bright pastel blobs. Dark mode: grey, purple, blue and
  // teal glows that read on a near-black background. No orange anywhere
  // (Justin's request 2026-11-30 — the orange blob dominated the page).
  const palette = dark
    ? [
        '#52525B', // grey
        '#2563EB', // blue
        '#7C3AED', // purple
        '#3F3F46', // dark grey
        '#0E7490', // teal
        '#4C1D95', // deep purple
        '#6D28D9', // violet
      ]
    : ['#93C5FD', '#98FB98', '#87CEFA', '#A5B4FC', '#BA55D3', '#40E0D0', '#67E8F9'];
  const blend = dark ? 'mix-blend-screen' : 'mix-blend-color';

  return (
    <div className="absolute inset-0 overflow-hidden -z-10">
      {settled ? (
        <PerimeterGlow />
      ) : (
        palette.map((color, i) => (
          <Blob
            key={color}
            color={color}
            className={`w-[500px] h-[500px] blur-3xl scale-75 md:scale-100 ${i === 0 && !dark ? 'mix-blend-multiply' : blend}`}
            animationName={`animateBlob${(i % 5) + 1}`}
            duration={`${12 + i * 3}s`}
            initialPosition={randomPosition()}
          />
        ))
      )}
    </div>
  );
};

export default Blobs;
