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
}> = ({ color, className, animationName, duration, initialPosition, settled, edgePosition }) => {
  return (
    <div
      className={`blob ${className}`}
      style={
        settled
          ? {
              backgroundColor: color,
              animation: "none",
              transition: "transform 1.5s ease-in-out",
              transform: `translate(${edgePosition})`,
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
// so they read as a glow around the edge with a clear middle.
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
    <div className="absolute w-full border overflow-hidden -z-10">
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
        />
      ))}
    </div>
  );
};

export default Blobs;
