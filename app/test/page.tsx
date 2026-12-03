'use client';

import React, { useState } from 'react';
import Blobs from '../Blobs';
import ParticleGlobe from './ParticleGlobe';
import Constellation from './Constellation';
import NeuralNetwork from './NeuralNetwork';
import { useTheme } from '../theme';

// ── /test — animation sandbox (NOT linked anywhere) ─────────────────
// Justin's 2026-12-02 request: a code recreation of the particle-
// globe video, refined here before it ever touches the home page.
// 2026-12-03: he asked to see two more animations in place of the
// globe — a constellation starfield and a neural network — so the
// page now has a view selector (Globe / Constellation / Neural).
// The home globe is untouched — this page only renders the candidates
// against the real app background gradient (Blobs), in both themes.
// Reachable only by typing /test; no link, button, or nav entry
// points here from anywhere in the app. Minimal: animation + toggles,
// no search box, no extra UI.
type View = 'globe' | 'constellation' | 'neural';

const VIEWS: { id: View; label: string }[] = [
  { id: 'globe', label: 'Globe' },
  { id: 'constellation', label: 'Constellation' },
  { id: 'neural', label: 'Neural' },
];

const pill =
  'rounded-full px-4 py-2 text-sm bg-black text-white dark:bg-white dark:text-black';
const pillActive =
  'rounded-full px-4 py-2 text-sm bg-cyan-400 text-black';

export default function TestPage() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  // Default is the particle globe (the behaviour before the selector
  // existed). Arcs start OFF, matching the home page idle state (no
  // arcs until a search starts); the toggle lets Justin see them on/off.
  const [view, setView] = useState<View>('globe');
  const [showArcs, setShowArcs] = useState(false);

  return (
    <div className="relative flex min-h-dvh w-full flex-col items-center justify-center overflow-hidden">
      <Blobs dark={isDark} />
      {view === 'globe' && (
        <ParticleGlobe dark={isDark} showArcs={showArcs} />
      )}
      {view === 'constellation' && <Constellation dark={isDark} />}
      {view === 'neural' && <NeuralNetwork dark={isDark} />}
      {/* Minimal test controls only: view selector + theme, and the
          arcs toggle when the globe is showing (arcs are a globe
          feature). Nothing else. */}
      <div className="fixed bottom-6 left-0 right-0 z-10 flex flex-wrap justify-center gap-2 px-4">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            onClick={() => setView(v.id)}
            className={view === v.id ? pillActive : pill}
          >
            {v.label}
          </button>
        ))}
        <button type="button" onClick={toggleTheme} className={pill}>
          {isDark ? 'Light mode' : 'Dark mode'}
        </button>
        {view === 'globe' && (
          <button
            type="button"
            onClick={() => setShowArcs((v) => !v)}
            className={pill}
          >
            Arcs: {showArcs ? 'on' : 'off'}
          </button>
        )}
      </div>
    </div>
  );
}
