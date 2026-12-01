'use client';

import React, { useEffect } from 'react';

const generateRandomKeyframes = (name: string) => {
  // Each stop is a random point on the screen, and the blob is CENTERED
  // on it (the -100px is half the 200px blob). Before this fix the
  // translate put the blob's top-left corner on the point, so every
  // blob's centre sat 250px down-and-right of its point and the whole
  // gradient heavily favoured the bottom-right of the screen
  // (Justin's 2026-12-01 report).
  // The points stay in the CENTRAL part of the screen (x 20-80vw, y
  // 30-70vh) so the blobs overlap and flow together like lava instead
  // of drifting to opposite corners and separating into four distinct
  // balls (Justin's 2026-12-01 request — he wants a smooth flow of
  // colour, not separate balls and not one big uniform blob).
  const randomPoint = () =>
    `calc(${(20 + Math.random() * 60).toFixed(1)}vw - 100px), calc(${(30 + Math.random() * 40).toFixed(1)}vh - 100px)`;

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
  // way (see generateRandomKeyframes) — also kept central so the flow
  // starts connected, not as separate balls.
  const randomPosition = () =>
    `calc(${(20 + Math.random() * 60).toFixed(1)}vw - 100px), calc(${(30 + Math.random() * 40).toFixed(1)}vh - 100px)`;

  // Only FOUR blobs (Justin's 2026-12-01 request — "less blob in
  // general"). Four small blobs is a good amount; the problem was never
  // the count, it was that they separated into distinct balls instead
  // of flowing together.
  // Dark mode: the CYAN colours are BACK (Justin's 2026-12-01
  // correction — he did NOT ask for the colours to change, he asked
  // to not have one large cyan blob). These are the cyan-forward
  // shades he liked — cyan, cyan, a greener teal, deep blue — all one
  // family, so the four blobs blend into a smooth cyan flow like
  // lava instead of reading as four different-coloured balls. The
  // fix for "one large cyan blob" is the flow (they overlap and
  // morph), not new colours.
  // Light mode: deep, rich colours like dark mode (his 2026-12-01
  // request). No pink, no light purple, no pastels at all — the deep
  // 700/800 shades: deep blue, deep teal, deep cyan, deep indigo.
  const palette = dark
    ? ['#22D3EE', '#06B6D4', '#2DD4BF', '#1E40AF']
    : ['#1E40AF', '#0F766E', '#0891B2', '#3730A3'];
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
          className={`w-[200px] h-[200px] blur-3xl scale-75 md:scale-100 ${i === 0 && !dark ? 'mix-blend-multiply' : blend}`}
          animationName={`animateBlob${(i % 5) + 1}`}
          // Slow and ambient, but not too slow (Justin's 2026-12-01
          // correction — the 60-105s drift was ironically too slow, it
          // needs sped up a little; the original 12-30s was a rave).
          // A full cycle takes 35-59 seconds now: calm, visible flow,
          // not a rave and not frozen.
          duration={`${35 + i * 8}s`}
          initialPosition={randomPosition()}
          // 0.6, not 1: at full opacity the blobs covered the whole
          // screen and the dark background never showed (Justin's
          // 2026-12-01 report — the gradient was overwhelming). The
          // blobs are 200px now (were 500, then 400, then 340, then
          // 240) and there are only four of them, because they still
          // dominated the entire background (his 2026-12-01 request —
          // "less blob in general"). The settled (results) dimming to
          // 0.12 is unchanged.
          opacity={settled ? 0.12 : 0.6}
        />
      ))}
    </div>
  );
};

export default Blobs;
