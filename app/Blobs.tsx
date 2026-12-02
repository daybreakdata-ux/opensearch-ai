'use client';

import React, { useEffect, useMemo } from 'react';

// A point on the screen, in vw (x) and vh (y).
type Point = { x: number; y: number };

const randomFullPoint = (): Point => ({
  x: Math.random() * 100,
  y: Math.random() * 100,
});

// Offset from the group centre. Bounded to ±30vw in X and ±20vh in
// Y, so the cluster spans 60vw x 40vh — the same spread the blobs
// had when they were locked to the central area (x 20-80vw, y
// 30-70vh). This keeps the blobs constrained to EACH OTHER
// (overlapping and flowing like lava) while the group centre roams
// the whole screen.
const randomOffset = (): Point => ({
  x: Math.random() * 60 - 30,
  y: Math.random() * 40 - 20,
});

// Each stop is a point on the screen, and the blob is CENTERED on it
// (the -100px is half the 200px blob). Before this fix the translate
// put the blob's top-left corner on the point, so every blob's centre
// sat 250px down-and-right of its point and the whole gradient
// heavily favoured the bottom-right of the screen (Justin's
// 2026-12-01 report).
const pointToTranslate = (p: Point) =>
  `calc(${p.x.toFixed(1)}vw - 100px), calc(${p.y.toFixed(1)}vh - 100px)`;

const generateRandomKeyframes = (name: string, center: Point[]) => {
  // Each blob's stop is the group centre at that stop plus its own
  // bounded offset, so all the blobs travel together as one cluster:
  // the cluster can go anywhere on the screen, but the blobs never
  // drift apart from each other (Justin's 2026-12-01 request —
  // keep them constrained to each other like they were in the
  // central area, but let them move everywhere).
  const addOffset = (c: Point) => {
    const o = randomOffset();
    return { x: c.x + o.x, y: c.y + o.y };
  };
  const startEndPosition = addOffset(center[0]);
  const midPosition1 = addOffset(center[1]);
  const midPosition2 = addOffset(center[2]);
  const midPosition3 = addOffset(center[3]);
  // Uneven stop percentages, randomised per blob, so the speed is
  // CONSTANTLY VARYING (Justin's 2026-12-01 request). Instead of a
  // steady 25% per leg, each leg takes a different slice of the
  // cycle, so the blob speeds up and slows down as it flows — on top
  // of the ease-in-out which already varies the speed within a leg.
  // The ranges keep the stops in order (p1 < p2 < p3 always).
  const p1 = 12 + Math.random() * 18; // 12-30%
  const p2 = 38 + Math.random() * 17; // 38-55%
  const p3 = 62 + Math.random() * 18; // 62-80%
  return `
    @keyframes ${name} {
      0% { transform: translate(${pointToTranslate(startEndPosition)}); }
      ${p1.toFixed(0)}% { transform: translate(${pointToTranslate(midPosition1)}); }
      ${p2.toFixed(0)}% { transform: translate(${pointToTranslate(midPosition2)}); }
      ${p3.toFixed(0)}% { transform: translate(${pointToTranslate(midPosition3)}); }
      100% { transform: translate(${pointToTranslate(startEndPosition)}); }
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
  // The group centre path, generated once per page load. All five
  // keyframe animations share it, so the cluster roams the FULL
  // screen together (the centre points are anywhere in 0-100vw /
  // 0-100vh) while the blobs stay within their ±30vw / ±20vh offsets
  // of it — constrained to each other, free to go everywhere.
  const groupCenter = useMemo<Point[]>(
    () => [randomFullPoint(), randomFullPoint(), randomFullPoint(), randomFullPoint()],
    [],
  );

  useEffect(() => {
    const style = document.createElement('style');
    style.innerHTML = `
      ${generateRandomKeyframes('animateBlob1', groupCenter)}
      ${generateRandomKeyframes('animateBlob2', groupCenter)}
      ${generateRandomKeyframes('animateBlob3', groupCenter)}
      ${generateRandomKeyframes('animateBlob4', groupCenter)}
      ${generateRandomKeyframes('animateBlob5', groupCenter)}
    `;
    document.head.appendChild(style);

    return () => {
      document.head.removeChild(style);
    };
  }, [groupCenter]);

  // The blob's starting spot: the group centre's first point plus a
  // bounded offset, so the blobs start clustered (no jump when the
  // animation begins — the 0% keyframe is the same centre + offset).
  const randomPosition = () => {
    const o = randomOffset();
    return pointToTranslate({ x: groupCenter[0].x + o.x, y: groupCenter[0].y + o.y });
  };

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
          // A little faster now, and the speed constantly varies
          // (Justin's 2026-12-01 request). A full cycle takes 25-43
          // seconds (was 35-59s), and the uneven keyframe stops (see
          // generateRandomKeyframes) mean each leg takes a different
          // slice of the cycle, so the blob is always speeding up or
          // slowing down instead of cruising at one pace. Still calm,
          // not a rave.
          duration={`${25 + i * 6}s`}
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
