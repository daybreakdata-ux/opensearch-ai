'use client';

// The gooey loading dots (Justin's 2026-12-02 request, from the GIF he
// sent): three cyan/teal dots that stretch toward each other and merge
// with a gooey bridge, then separate — the "peanut" in the GIF is two
// dots merged. Recreated in CSS/SVG, because the file he sent is a
// single still frame (a JPEG, 800x600), not an animation — so it is
// natively transparent and floats over the app's own background in
// both light and dark mode. Colors sampled from the frame: left dot
// #00ffdd (teal), right dot #00d8ff (cyan-blue), middle a blend
// #00ebee. The frame's dark navy background #0e1e2e is NOT used — the
// dots have no background at all.
export default function GooeyLoader() {
  return (
    <div className="flex justify-center" role="status" aria-label="Loading">
      {/* SVG goo filter: blur the dots, then sharpen the alpha so the
          blurred overlap becomes a stretchy bridge, then composite the
          sharp dots back on top. The filter region is generous so the
          blur never clips at the edges. (width/height 0, not
          display:none — a hidden SVG's filter would not resolve.) */}
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <defs>
          <filter id="orion-goo" x="-50%" y="-150%" width="200%" height="400%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="7" result="blur" />
            <feColorMatrix
              in="blur"
              mode="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 19 -9"
              result="goo"
            />
            <feComposite in="SourceGraphic" in2="goo" operator="atop" />
          </filter>
        </defs>
      </svg>
      <style>{`
        @keyframes gooey-dot-left {
          0%, 100% { transform: translateX(0); }
          50% { transform: translateX(24px); }
        }
        @keyframes gooey-dot-right {
          0%, 100% { transform: translateX(0); }
          50% { transform: translateX(-24px); }
        }
      `}</style>
      <div
        className="relative"
        style={{ width: 102, height: 22, filter: 'url(#orion-goo)' }}
      >
        {/* Left dot: starts merged with the middle (the GIF frame),
            then separates while the right dot moves in — they
            alternate, so the peanut swings from side to side. */}
        <span
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: 22,
            height: 22,
            borderRadius: '50%',
            background: '#00ffdd',
            animation: 'gooey-dot-left 1.6s ease-in-out infinite',
            animationDelay: '-0.8s',
          }}
        />
        <span
          style={{
            position: 'absolute',
            left: 40,
            top: 0,
            width: 22,
            height: 22,
            borderRadius: '50%',
            background: '#00ebee',
          }}
        />
        <span
          style={{
            position: 'absolute',
            left: 80,
            top: 0,
            width: 22,
            height: 22,
            borderRadius: '50%',
            background: '#00d8ff',
            animation: 'gooey-dot-right 1.6s ease-in-out infinite',
          }}
        />
      </div>
    </div>
  );
}
