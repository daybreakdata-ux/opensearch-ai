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
// rejected for exactly that). The gradient angle rotates (36 s per
// revolution), so the colors travel around the perimeter and change at
// every point on the edge; the opacity pulses so the intensity fades in
// and out. The blobs are NOT shown once settled: on a phone they are
// nearly as wide as the screen, so they washed the whole page instead of
// hugging the edge (the "bunched in the corner" and full-screen purple
// wash in Justin's 2026-11-30 screenshots).
const PerimeterGlow: React.FC = () => {
  return (
    <div
      className="absolute inset-0"
      style={{
        background:
          "conic-gradient(from var(--glow-angle, 0deg), #ff2d78, #ff8a00, #ffe600, #00e676, #00e5ff, #2979ff, #d500f9, #ff2d78)",
        // Mask to a border band: only the outer 32px shows, the middle
        // stays clear so the answer is readable against a plain
        // background. The wrapper's blur softens the band into a glow.
        WebkitMask:
          "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
        WebkitMaskComposite: "xor",
        mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
        maskComposite: "exclude",
        padding: "32px",
        animation:
          "spinGlowAngle 36s linear infinite, glowPulse 7s ease-in-out infinite",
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
      /* Perimeter glow: the conic angle rotates so the colors travel
         around the edge, and the opacity pulses so the glow fades in
         and out in varying intensities. */
      @property --glow-angle {
        syntax: '<angle>';
        initial-value: 0deg;
        inherits: false;
      }
      @keyframes spinGlowAngle {
        to { --glow-angle: 360deg; }
      }
      @keyframes glowPulse {
        0%, 100% { opacity: 0.35; }
        50% { opacity: 0.8; }
      }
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
