'use client';

import React, { useEffect } from 'react';

const generateRandomKeyframes = (name: string) => {
  // Each stop is a random point on the screen, and the blob is CENTERED
  // on it (the -120px is half the 240px blob). Before this fix the
  // translate put the blob's top-left corner on the point, so every
  // blob's centre sat 250px down-and-right of its point and the whole
  // gradient heavily favoured the bottom-right of the screen
  // (Justin's 2026-12-01 report).
  const randomPoint = () =>
    `calc(${Math.random() * 100}vw - 120px), calc(${Math.random() * 100}vh - 120px)`;

  const startEndPosition = randomPoint();
  const midPosition1 = randomPoint();
  const midPosition2 = randomPoint();
  const midPosition3 = randomPoint();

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

  // The blob's starting spot is a random point too, centred the same
  // way (see generateRandomKeyframes).
  const randomPosition = () =>
    `calc(${Math.random() * 100}vw - 120px), calc(${Math.random() * 100}vh - 120px)`;

  // Light mode: DARKER, deeper blobs (Justin's 2026-12-01 request —
  // the pastels were too washed out). Same hues as before, just the
  // deeper 500/600 shades instead of the light 200/300 pastels.
  // Dark mode: cyan-forward glows that read on a near-black background
  // (Justin's 2026-12-01 request — more cyan in dark mode; the
  // purples are gone). A deep blue, a sky blue and a greener teal are
  // in there too so it does not read as one solid cyan wash (his
  // 2026-12-01 report). No orange anywhere.
  const palette = dark
    ? [
        '#22D3EE', // cyan (brand)
        '#06B6D4', // cyan
        '#0891B2', // deep cyan
        '#2DD4BF', // teal (greener — breaks up the cyan)
        '#1E40AF', // deep blue (contrast)
        '#38BDF8', // sky blue
        '#0E7490', // teal
      ]
    : ['#3B82F6', '#22C55E', '#0EA5E9', '#6366F1', '#9333EA', '#14B8A6', '#06B6D4'];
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
          className={`w-[240px] h-[240px] blur-3xl scale-75 md:scale-100 ${i === 0 && !dark ? 'mix-blend-multiply' : blend}`}
          animationName={`animateBlob${(i % 5) + 1}`}
          duration={`${12 + i * 3}s`}
          initialPosition={randomPosition()}
          // 0.6, not 1: at full opacity the 7 blobs covered the whole
          // screen and the dark background never showed (Justin's
          // 2026-12-01 report — the gradient was overwhelming). The
          // blobs are 240px now (were 500, then 400, then 340) because
          // they still dominated the entire background, especially in
          // dark mode (his 2026-12-01 request). The settled (results)
          // dimming to 0.12 is unchanged.
          opacity={settled ? 0.12 : 0.6}
        />
      ))}
    </div>
  );
};

export default Blobs;
