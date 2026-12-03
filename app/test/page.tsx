'use client';

import React, { useState } from 'react';
import Blobs from '../Blobs';
import ParticleGlobe from './ParticleGlobe';
import { useTheme } from '../theme';

// ── /test — particle-globe sandbox (NOT linked anywhere) ───────────
// Justin's 2026-12-02 request: a code recreation of the particle-
// globe video (glowing cyan dots + particles exploding off the
// surface), refined here before it ever touches the home page. The
// home globe is untouched — this page only renders the new globe
// against the real app background gradient (Blobs), in both themes.
// Reachable only by typing /test; no link, button, or nav entry
// points here from anywhere in the app. Minimal: globe + two toggles,
// no search box, no extra UI.
export default function TestPage() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  // Arcs start OFF, matching the home page idle state (no arcs until
  // a search starts). The toggle lets Justin see them on/off.
  const [showArcs, setShowArcs] = useState(false);

  return (
    <div className="relative flex min-h-dvh w-full flex-col items-center justify-center overflow-hidden">
      <Blobs dark={isDark} />
      <ParticleGlobe dark={isDark} showArcs={showArcs} />
      {/* Minimal test controls only: theme + arcs. Nothing else. */}
      <div className="fixed bottom-6 left-0 right-0 z-10 flex justify-center gap-2">
        <button
          type="button"
          onClick={toggleTheme}
          className="rounded-full bg-black px-4 py-2 text-sm text-white dark:bg-white dark:text-black"
        >
          {isDark ? 'Light mode' : 'Dark mode'}
        </button>
        <button
          type="button"
          onClick={() => setShowArcs((v) => !v)}
          className="rounded-full bg-black px-4 py-2 text-sm text-white dark:bg-white dark:text-black"
        >
          Arcs: {showArcs ? 'on' : 'off'}
        </button>
      </div>
    </div>
  );
}
