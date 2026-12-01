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
  settled?: boolean;
  edgePosition?: string;
  edgeAxis?: "X" | "Y";
  driftDuration?: string;
  fadeDuration?: string;
  fadeDelay?: string;
}> = ({ color, className, animationName, duration, initialPosition, settled, edgePosition, edgeAxis, driftDuration, fadeDuration, fadeDelay }) => {
  return (
    <div
      // All blobs share one origin (absolute, top-left of this inset-0
      // container) so `translate(edgePosition)` positions each one from
      // the same point. Before this, the blobs sat in normal flow and
      // stacked 500px apart, so the edge offsets landed most of them far
      // below the screen and only one or two showed up, bunched in a
      // corner (Justin's 2026-11-30 screenshot).
      className={`blob absolute left-0 top-0 ${className}`}
      style={
        settled
          ? {
              backgroundColor: color,
              transition: "transform 1.5s ease-in-out",
              transform: `translate(${edgePosition})`,
              // Neon edge glow (Justin's 2026-11-30 request): NOT a crisp
              // line. Each settled blob keeps gliding along its edge (the
              // standalone `translate` property, so it composes with the
              // edge `transform` above) and fades in and out, so the glow
              // moves around the perimeter in varying intensities, like
              // the drifting gradient used to — but confined to the edges.
              animation: `driftEdge${edgeAxis} ${driftDuration} ease-in-out infinite alternate, glowFade ${fadeDuration} ease-in-out infinite`,
              animationDelay: `0s, ${fadeDelay}`,
            }
          : {
              backgroundColor: color,
              animation: `${animationName} ${duration} infinite ease-in-out`,
              transform: `translate(${initialPosition})`,
            }
      }
    ></div>
  );
};

// Where each blob rests when settled: around the perimeter, half off-screen,
// so they read as a glow around the edge with a clear middle. These are
// offsets from the shared top-left origin (each blob is absolutely
// positioned at 0,0), so they spread around the whole perimeter.
const EDGE_POSITIONS = [
  "50vw, -25vh", // top
  "90vw, 20vh", // right, upper
  "85vw, 90vh", // right, lower
  "50vw, 100vh", // bottom
  "5vw, 85vh", // left, lower
  "-10vw, 40vh", // left
  "20vw, -20vh", // top, left
];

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
      /* Settled edge glow: blobs slide along their edge (top/bottom slide
         sideways, left/right slide up and down) and fade in and out, each
         on its own slow rhythm. The translate property animates
         independently of the edge transform, so the glide to the edge
         still works. */
      @keyframes driftEdgeX {
        from { translate: -16vw 0; }
        to { translate: 16vw 0; }
      }
      @keyframes driftEdgeY {
        from { translate: 0 -14vh; }
        to { translate: 0 14vh; }
      }
      @keyframes glowFade {
        0%, 100% { opacity: 0.25; }
        50% { opacity: 0.7; }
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
      {palette.map((color, i) => (
        <Blob
          key={color}
          color={color}
          className={`w-[500px] h-[500px] blur-3xl scale-75 md:scale-100 ${i === 0 && !dark ? 'mix-blend-multiply' : blend}`}
          animationName={`animateBlob${(i % 5) + 1}`}
          duration={`${12 + i * 3}s`}
          initialPosition={randomPosition()}
          settled={settled}
          edgePosition={EDGE_POSITIONS[i % EDGE_POSITIONS.length]}
          // Top and bottom blobs (indices 0, 3, 6) slide sideways along
          // their edge; left and right blobs slide up and down. Each has
          // its own slow drift and fade rhythm so the glow never sits
          // still or at one intensity.
          edgeAxis={i % 3 === 0 ? "X" : "Y"}
          driftDuration={`${26 + i * 3}s`}
          fadeDuration={`${7 + (i % 4) * 2}s`}
          fadeDelay={`${-i * 1.3}s`}
        />
      ))}
    </div>
  );
};

export default Blobs;
