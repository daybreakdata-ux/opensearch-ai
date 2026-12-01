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
  opacity?: number;
}> = ({ color, className, animationName, duration, initialPosition, opacity = 1 }) => {
  return (
    <div
      className={`blob absolute left-0 top-0 ${className}`}
      style={{
        backgroundColor: color,
        animation: `${animationName} ${duration} infinite ease-in-out`,
        transform: `translate(${initialPosition})`,
        opacity,
      }}
    ></div>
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

  // Light mode: bright pastel blobs. Dark mode: cyan-forward glows that
  // read on a near-black background (Justin's 2026-12-01 request — more
  // cyan in dark mode; the purples are gone). No orange anywhere.
  const palette = dark
    ? [
        '#22D3EE', // cyan (brand)
        '#06B6D4', // cyan
        '#0891B2', // deep cyan
        '#0E7490', // teal
        '#67E8F9', // light cyan
        '#2563EB', // blue (one, for depth)
        '#52525B', // grey (one neutral)
      ]
    : ['#93C5FD', '#98FB98', '#87CEFA', '#A5B4FC', '#BA55D3', '#40E0D0', '#67E8F9'];
  const blend = dark ? 'mix-blend-screen' : 'mix-blend-color';

  return (
    <div className="absolute inset-0 overflow-hidden -z-10">
      {/* The results page uses the same drifting gradient as the home
          page — the ring glow is gone (Justin's 2026-11-30 request). Once
          an answer loads the blobs are just way, way dimmer (opacity
          0.12) so the text stays readable, about as subtle as the ring
          was. */}
      {palette.map((color, i) => (
        <Blob
          key={color}
          color={color}
          className={`w-[500px] h-[500px] blur-3xl scale-75 md:scale-100 ${i === 0 && !dark ? 'mix-blend-multiply' : blend}`}
          animationName={`animateBlob${(i % 5) + 1}`}
          duration={`${12 + i * 3}s`}
          initialPosition={randomPosition()}
          opacity={settled ? 0.12 : 1}
        />
      ))}
    </div>
  );
};

export default Blobs;
