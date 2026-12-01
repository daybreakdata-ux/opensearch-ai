'use client';

import React, { useEffect } from 'react';

const generateRandomKeyframes = (name: string) => {
  // Each stop is a random point on the screen, and the blob is CENTERED
  // on it (the -100px is half the 200px blob). Before this fix the
  // translate put the blob's top-left corner on the point, so every
  // blob's centre sat 250px down-and-right of its point and the whole
  // gradient heavily favoured the bottom-right of the screen
  // (Justin's 2026-12-01 report).
  const randomPoint = () =>
    `calc(${Math.random() * 100}vw - 100px), calc(${Math.random() * 100}vh - 100px)`;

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
    `calc(${Math.random() * 100}vw - 100px), calc(${Math.random() * 100}vh - 100px)`;

  // Only FOUR blobs now (Justin's 2026-12-01 request — "less blob in
  // general"). Seven blobs at 240px still dominated the whole
  // background. Four small blobs drifting very slowly is ambient, not
  // a rave. Each mode gets four DISTINCT colours, so the gradient
  // reads as separate hues instead of one wash.
  // Dark mode: cyan (brand), deep blue, emerald green, indigo — four
  // distinct hues, not all the same shade of cyan (his 2026-12-01
  // report — too much of the dark gradient was one cyan).
  // Light mode: deep, rich colours like dark mode (his 2026-12-01
  // request). The pastels were "incredibly pasty and girly" — no
  // pink, no light purple, no pastels at all. These are the deep
  // 700/800 shades: deep blue, deep teal, deep cyan, deep indigo.
  const palette = dark
    ? ['#22D3EE', '#1E40AF', '#059669', '#4338CA']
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
          // SLOW and ambient (Justin's 2026-12-01 request — "slow and
          // ambient, not like a rave of lights"). A full drift cycle
          // takes 60–105 seconds now, not 12–30. The blobs barely
          // move; they breathe.
          duration={`${60 + i * 15}s`}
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
