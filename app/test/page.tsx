'use client';

import React, { useState } from 'react';
import Blobs from '../Blobs';
import ParticleGlobe from './ParticleGlobe';
import SolidGlobe from './SolidGlobe';
import Constellation from './Constellation';
import NeuralNetwork from './NeuralNetwork';
import dynamic from 'next/dynamic';
// Logo3D uses Three.js (WebGL) — client-only, so it is loaded with
// ssr: false and never runs during server rendering.
const Logo3D = dynamic(() => import('./Logo3D'), { ssr: false });
import { useTheme } from '../theme';

// ── /test — animation sandbox (NOT linked anywhere) ─────────────────
// Justin's 2026-12-02 request: a code recreation of the particle-
// globe video, refined here before it ever touches the home page.
// 2026-12-03: he asked to see two more animations in place of the
// globe — a constellation starfield and a neural network — so the
// page now has a view selector (Globe / Constellation / Neural).
// 2026-12-06: Justin asked for the Orion logo itself as a real 3D
// element, viewed from the left, to consider replacing the globe —
// so there is now a Logo 3D view (Logo3D), and it is the default
// until he decides. The home globe is untouched — this page only
// renders the candidates against the real app background gradient
// (Blobs), in both themes.
type View = 'globe' | 'solid' | 'constellation' | 'neural' | 'logo3d';

const VIEWS: { id: View; label: string }[] = [
  { id: 'globe', label: 'Globe' },
  { id: 'solid', label: 'Solid' },
  { id: 'constellation', label: 'Constellation' },
  { id: 'neural', label: 'Neural' },
  { id: 'logo3d', label: 'Logo 3D' },
];

const pill =
  'rounded-full px-4 py-2 text-sm bg-black text-white dark:bg-white dark:text-black';
const pillActive =
  'rounded-full px-4 py-2 text-sm bg-cyan-400 text-black';

export default function TestPage() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  // Default is the 3D logo (Justin's 2026-12-06 request — he asked
  // to see the logo as a real 3D element, viewed from the left, to
  // consider replacing the globe). Arcs start OFF, matching the home
  // page idle state (no arcs until a search starts); the toggle lets
  // Justin see them on/off.
  const [view, setView] = useState<View>('logo3d');
  const [showArcs, setShowArcs] = useState(false);

  return (
    <div className="relative flex min-h-dvh w-full flex-col items-center justify-center overflow-hidden">
      <Blobs dark={isDark} />
      {view === 'globe' && (
        <ParticleGlobe dark={isDark} showArcs={showArcs} />
      )}
      {view === 'solid' && <SolidGlobe dark={isDark} />}
      {view === 'constellation' && <Constellation dark={isDark} />}
      {view === 'neural' && <NeuralNetwork dark={isDark} />}
      {view === 'logo3d' && <Logo3D />}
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
