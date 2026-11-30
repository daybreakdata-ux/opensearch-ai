import { useEffect } from "react";

const Blob: React.FC<{
  color: string;
  className: string;
  animationName: string;
  duration: string;
  initialPosition: string;
}> = ({ color, className, animationName, duration, initialPosition }) => {
  return (
    <div
      className={`blob ${className}`}
      style={{
        backgroundColor: color,
        animation: `${animationName} ${duration} infinite ease-in-out`,
        transform: `translate(${initialPosition})`,
      }}
    ></div>
  );
};

const Blobs: React.FC<{ dark?: boolean; settled?: boolean }> = ({
  dark = false,
  settled = false,
}) => {
  const blend = dark ? "mix-blend-screen" : "mix-blend-multiply";
  // Dark palette: grey, blue, purple, dark grey, teal, deep purple, violet.
  // Light palette: light blue, green, sky, indigo, purple, turquoise, cyan.
  // No orange anywhere (Justin's 2026-11-30 request).
  const palette = dark
    ? ["#6B7280", "#3B82F6", "#8B5CF6", "#4B5563", "#14B8A6", "#6D28D9", "#7C3AED"]
    : ["#93C5FD", "#4ADE80", "#38BDF8", "#818CF8", "#A855F7", "#2DD4BF", "#22D3EE"];

  const randomPosition = () => {
    const x = Math.floor(Math.random() * 100);
    const y = Math.floor(Math.random() * 100);
    return `${x}vw, ${y}vh`;
  };

  useEffect(() => {
    const styles = `
      @keyframes animateBlob1 {
        0% { transform: translate(0vw, 0vh) scale(1); }
        25% { transform: translate(25vw, 20vh) scale(1.2); }
        50% { transform: translate(50vw, -10vh) scale(0.8); }
        75% { transform: translate(75vw, 30vh) scale(1.1); }
        100% { transform: translate(0vw, 0vh) scale(1); }
      }
      @keyframes animateBlob2 {
        0% { transform: translate(0vw, 0vh) scale(1); }
        25% { transform: translate(-20vw, 25vh) scale(1.1); }
        50% { transform: translate(10vw, -20vh) scale(0.9); }
        75% { transform: translate(-30vw, 10vh) scale(1.2); }
        100% { transform: translate(0vw, 0vh) scale(1); }
      }
      @keyframes animateBlob3 {
        0% { transform: translate(0vw, 0vh) scale(1); }
        25% { transform: translate(15vw, -25vh) scale(0.9); }
        50% { transform: translate(-15vw, 20vh) scale(1.2); }
        75% { transform: translate(20vw, -15vh) scale(1); }
        100% { transform: translate(0vw, 0vh) scale(1); }
      }
      @keyframes animateBlob4 {
        0% { transform: translate(0vw, 0vh) scale(1); }
        25% { transform: translate(-25vw, -10vh) scale(1.2); }
        50% { transform: translate(20vw, 25vh) scale(0.8); }
        75% { transform: translate(-10vw, -20vh) scale(1.1); }
        100% { transform: translate(0vw, 0vh) scale(1); }
      }
      @keyframes animateBlob5 {
        0% { transform: translate(0vw, 0vh) scale(1); }
        25% { transform: translate(30vw, 15vh) scale(1.1); }
        50% { transform: translate(-20vw, -15vh) scale(0.9); }
        75% { transform: translate(10vw, 20vh) scale(1.2); }
        100% { transform: translate(0vw, 0vh) scale(1); }
      }
      /* Perimeter glow (Justin's 2026-11-30 request): once the answer
         loads, the blobs are replaced by a thin multicolour ring around
         the full perimeter of the screen, slowly rotating so the colours
         travel around the edge. The ring is the element's 3px padding,
         exposed by a mask that cuts out the middle; @property lets the
         conic gradient's angle animate. */
      @property --glow-angle {
        syntax: '<angle>';
        initial-value: 0deg;
        inherits: false;
      }
      @keyframes rotateGlow {
        to { --glow-angle: 360deg; }
      }
      .perimeter-glow {
        background: conic-gradient(from var(--glow-angle), #3b82f6, #8b5cf6, #06b6d4, #a855f7, #6366f1, #2dd4bf, #3b82f6);
        animation: rotateGlow 36s linear infinite;
        padding: 3px;
        -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
        -webkit-mask-composite: xor;
        mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
        mask-composite: exclude;
      }
    `;
    const styleSheet = document.createElement("style");
    styleSheet.innerText = styles;
    document.head.appendChild(styleSheet);

    return () => {
      document.head.removeChild(styleSheet);
    };
  }, []);

  // Answer loaded: no more drifting blobs. A thin ring of colour runs
  // around the whole screen edge and slowly rotates, with a soft blurred
  // copy behind it for the glow. The middle stays clear to read against.
  if (settled) {
    return (
      <div className="absolute inset-0 -z-10 pointer-events-none">
        <div className="absolute inset-0 perimeter-glow" />
        <div className="absolute inset-0 perimeter-glow blur-md opacity-60" />
      </div>
    );
  }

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
        />
      ))}
    </div>
  );
};

export default Blobs;
