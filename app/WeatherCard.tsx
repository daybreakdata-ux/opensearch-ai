// Dynamic weather card (redesign round 3, 2026-12-03, Justin's
// feedback): the outer shell is back to the dark navy/black it had
// before round 2 — the lighter grey inner panels stay exactly as
// they are. The 7-day forecast is half as wide now, with a new box
// beside it for the true sunrise/sunset times and wind gusts (new
// Open-Meteo fields in lib/weather.ts — this closes the round-1
// caveat that those fields were missing). The circled bars from
// round 2 stay gone, the color icons stay, and the animated scene
// (sky by time of day + weather animations) stays. Modeled on the
// Dynamic Weather Card from SmartHomeScene's top-10 list, but
// Orion's own version, not a copy. All animations are CSS
// transforms/opacity (GPU-friendly) so it stays smooth on a phone.
// Round 4 (2026-12-03): a sun-path arc fills the Sun & wind box —
// that box had only 3 rows next to the 7-day box's 7, so its bottom
// half was blank grey panel. The arc (sunrise left, sunset right, a
// sun dot riding it by the current time, dimmed below the horizon
// at night) fills the blank space.
import type { WeatherResult } from "@/lib/weather";
import { aqiCategory } from "@/lib/air-quality";

function compass(deg: number): string {
	const dirs = [
		"N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
		"S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW",
	];
	return dirs[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}

function hourLabel(isoHour: string): string {
	const h = parseInt(isoHour.slice(11, 13), 10);
	if (!Number.isFinite(h)) return "";
	if (h === 0) return "12 AM";
	if (h === 12) return "12 PM";
	return h < 12 ? `${h} AM` : `${h - 12} PM`;
}

function dayLabel(isoDate: string, index: number): string {
	if (index === 0) return "Today";
	const d = new Date(`${isoDate}T12:00:00`);
	if (Number.isNaN(d.getTime())) return isoDate;
	return d.toLocaleDateString("en-US", { weekday: "short" });
}

// "2026-12-03T07:42" -> "7:42 AM" (Open-Meteo sunrise/sunset are
// local ISO times for the location).
function timeLabel(iso: string): string {
	const h = parseInt(iso.slice(11, 13), 10);
	const m = iso.slice(14, 16);
	if (!Number.isFinite(h) || m.length !== 2) return "";
	const hour12 = h % 12 === 0 ? 12 : h % 12;
	return `${hour12}:${m} ${h < 12 ? "AM" : "PM"}`;
}

// Deterministic pseudo-random from an index — no Math.random(), so
// the server render and the client render agree (no hydration
// mismatch) and the animation layout is stable.
function prand(i: number, seed: number): number {
	const x = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
	return x - Math.floor(x);
}

// ---- Colorful condition icons -----------------------------------
// Filled inline SVGs with real weather colors — yellow sun, grey
// clouds, blue rain, white snow, yellow lightning — drawn from the
// same WMO codes everywhere (current conditions, hourly strip,
// 7-day rows). No external fetch, works offline.

const CLOUD = "M17.5 19a4.5 4.5 0 0 0 .42-8.98 6 6 0 0 0-11.7 1.62A4 4 0 0 0 7 19h10.5z";

function WeatherIcon({
	code,
	isDay,
	size = 24,
}: {
	code: number;
	isDay?: boolean;
	size?: number;
}) {
	// Clear
	if (code === 0) {
		return isDay === false ? (
			<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
				<path
					d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"
					fill="#fde68a"
				/>
				<circle cx="17.5" cy="5.5" r="1.1" fill="#fff7d6" />
				<circle cx="20" cy="9" r="0.8" fill="#fff7d6" />
			</svg>
		) : (
			<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
				<g stroke="#f59e0b" strokeWidth="2" strokeLinecap="round">
					<line x1="12" y1="1.5" x2="12" y2="4" />
					<line x1="12" y1="20" x2="12" y2="22.5" />
					<line x1="1.5" y1="12" x2="4" y2="12" />
					<line x1="20" y1="12" x2="22.5" y2="12" />
					<line x1="4.6" y1="4.6" x2="6.4" y2="6.4" />
					<line x1="17.6" y1="17.6" x2="19.4" y2="19.4" />
					<line x1="19.4" y1="4.6" x2="17.6" y2="6.4" />
					<line x1="6.4" y1="17.6" x2="4.6" y2="19.4" />
				</g>
				<circle cx="12" cy="12" r="5" fill="#facc15" />
			</svg>
		);
	}
	// Partly cloudy — sun peeking out behind a grey cloud.
	if (code === 1 || code === 2) {
		return (
			<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
				<g stroke="#f59e0b" strokeWidth="1.8" strokeLinecap="round">
					<line x1="7" y1="1.5" x2="7" y2="3" />
					<line x1="1.5" y1="7" x2="3" y2="7" />
					<line x1="2.8" y1="2.8" x2="3.9" y2="3.9" />
				</g>
				<circle cx="7" cy="7" r="3.2" fill="#facc15" />
				<path d={CLOUD} fill="#94a3b8" />
				<path
					d="M7 15.5a4 4 0 0 1 .9-7.9"
					fill="none"
					stroke="#cbd5e1"
					strokeWidth="1.4"
					strokeLinecap="round"
				/>
			</svg>
		);
	}
	// Overcast — a solid grey cloud.
	if (code === 3) {
		return (
			<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
				<path d={CLOUD} fill="#94a3b8" />
				<path
					d="M7 15.5a4 4 0 0 1 .9-7.9"
					fill="none"
					stroke="#cbd5e1"
					strokeWidth="1.4"
					strokeLinecap="round"
				/>
				<path
					d="M10.5 19h7"
					stroke="#64748b"
					strokeWidth="1.4"
					strokeLinecap="round"
				/>
			</svg>
		);
	}
	// Fog — pale cloud with drifting fog lines.
	if (code === 45 || code === 48) {
		return (
			<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
				<path d={CLOUD} fill="#cbd5e1" />
				<g stroke="#94a3b8" strokeWidth="1.6" strokeLinecap="round">
					<line x1="7" y1="21" x2="17" y2="21" />
					<line x1="9" y1="23.5" x2="15" y2="23.5" opacity="0.7" />
				</g>
			</svg>
		);
	}
	// Rain / drizzle / showers — blue-grey cloud, blue drops.
	if ((code >= 51 && code <= 57) || (code >= 61 && code <= 67) || (code >= 80 && code <= 82)) {
		const drizzle = code >= 51 && code <= 57;
		return (
			<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
				<path d={CLOUD} fill="#7c8ba1" />
				<g fill={drizzle ? "#7dd3fc" : "#38bdf8"}>
					<path d="M8 19.2c-.7.9-1.4 1.7-1.4 2.4a1.4 1.4 0 0 0 2.8 0c0-.7-.7-1.5-1.4-2.4z" />
					<path d="M12 19.2c-.7.9-1.4 1.7-1.4 2.4a1.4 1.4 0 0 0 2.8 0c0-.7-.7-1.5-1.4-2.4z" />
					<path d="M16 19.2c-.7.9-1.4 1.7-1.4 2.4a1.4 1.4 0 0 0 2.8 0c0-.7-.7-1.5-1.4-2.4z" />
				</g>
			</svg>
		);
	}
	// Snow — grey cloud, white snowflakes.
	if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
		return (
			<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
				<path d={CLOUD} fill="#94a3b8" />
				<g stroke="#f0f9ff" strokeWidth="1.5" strokeLinecap="round">
					<line x1="8" y1="19" x2="8" y2="22.5" />
					<line x1="6.4" y1="19.9" x2="9.6" y2="21.6" />
					<line x1="9.6" y1="19.9" x2="6.4" y2="21.6" />
					<line x1="16" y1="19" x2="16" y2="22.5" />
					<line x1="14.4" y1="19.9" x2="17.6" y2="21.6" />
					<line x1="17.6" y1="19.9" x2="14.4" y2="21.6" />
				</g>
			</svg>
		);
	}
	// Thunderstorm — dark cloud, yellow bolt.
	return (
		<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
			<path d={CLOUD} fill="#64748b" />
			<path
				d="M13.2 14.5l-3.6 4.6h2l-1 3.9 4.2-5.2h-2.1l1-3.3z"
				fill="#facc15"
				stroke="#f59e0b"
				strokeWidth="0.6"
				strokeLinejoin="round"
			/>
		</svg>
	);
}

// Small colorful stat icons for the details grid.
function StatIcon({ kind, size = 20 }: { kind: string; size?: number }) {
	if (kind === "feels") {
		return (
			<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
				<path
					d="M10 4a2 2 0 0 1 4 0v8.3a4.5 4.5 0 1 1-4 0V4z"
					fill="#fca5a5"
					stroke="#ef4444"
					strokeWidth="1.2"
				/>
				<circle cx="12" cy="17" r="2.2" fill="#ef4444" />
			</svg>
		);
	}
	if (kind === "humidity") {
		return (
			<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
				<path
					d="M12 2.5c3 3.6 6 6.9 6 10.2a6 6 0 1 1-12 0c0-3.3 3-6.6 6-10.2z"
					fill="#38bdf8"
				/>
			</svg>
		);
	}
	if (kind === "wind") {
		return (
			<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#2dd4bf" strokeWidth="2" strokeLinecap="round" aria-hidden>
				<path d="M3 8h9.5a2.5 2.5 0 1 0-2.4-3.2" />
				<path d="M3 12.5h13.5a2.5 2.5 0 1 1-2.4 3.2" />
				<path d="M3 17h7" />
			</svg>
		);
	}
	if (kind === "precip") {
		return (
			<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
				<path
					d="M12 3a9 9 0 0 0-9 9h18a9 9 0 0 0-9-9z"
					fill="#60a5fa"
				/>
				<path d="M12 3v3" stroke="#2563eb" strokeWidth="1.6" strokeLinecap="round" />
				<path d="M5 15.5l-1 2.5M12 15.5l-1 2.5M19 15.5l-1 2.5" stroke="#38bdf8" strokeWidth="1.8" strokeLinecap="round" />
			</svg>
		);
	}
	if (kind === "cloud") {
		return (
			<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
				<path d={CLOUD} fill="#94a3b8" />
			</svg>
		);
	}
	return null;
}

// Sunrise / sunset icon: a half sun over a horizon line, arrow up
// for sunrise, down for sunset.
function SunEventIcon({ kind, size = 22 }: { kind: "rise" | "set"; size?: number }) {
	const sun = kind === "rise" ? "#fbbf24" : "#fb923c";
	const ray = kind === "rise" ? "#f59e0b" : "#ea580c";
	return (
		<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
			<path d="M4 15a8 8 0 0 1 16 0z" fill={sun} />
			<g stroke={ray} strokeWidth="1.8" strokeLinecap="round">
				<line x1="12" y1="2" x2="12" y2="5.5" />
				<line x1="4.5" y1="5" x2="6.8" y2="7.3" />
				<line x1="19.5" y1="5" x2="17.2" y2="7.3" />
			</g>
			<line x1="2" y1="18" x2="22" y2="18" stroke="#94a3b8" strokeWidth="1.8" strokeLinecap="round" />
			{kind === "rise" ? (
				<path
					d="M12 21v-2.5M10.5 19.8L12 18.3l1.5 1.5"
					fill="none"
					stroke={ray}
					strokeWidth="1.6"
					strokeLinecap="round"
					strokeLinejoin="round"
				/>
			) : (
				<path
					d="M12 18.3V21M10.5 19.8L12 21.3l1.5-1.5"
					fill="none"
					stroke={ray}
					strokeWidth="1.6"
					strokeLinecap="round"
					strokeLinejoin="round"
				/>
			)}
		</svg>
	);
}

// Wind gust icon: wind lines in sky blue.
function GustIcon({ size = 22 }: { size?: number }) {
	return (
		<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#0ea5e9" strokeWidth="2" strokeLinecap="round" aria-hidden>
			<path d="M3 8h9.5a2.5 2.5 0 1 0-2.4-3.2" />
			<path d="M3 12.5h13.5a2.5 2.5 0 1 1-2.4 3.2" />
			<path d="M3 17h7" />
		</svg>
	);
}

// Minutes since midnight for a local ISO time ("2026-12-03T07:42").
function minutesOf(iso: string): number | null {
	const h = parseInt(iso.slice(11, 13), 10);
	const m = parseInt(iso.slice(14, 16), 10);
	if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
	return h * 60 + m;
}

// Sun-path arc for the Sun & wind box: a half-circle for the sun's
// path across the sky, sunrise at the left end, sunset at the right.
// A yellow dot rides the arc at the current time; at night the dot
// sits below the horizon, dimmed, showing how far through the night
// it is. Inline SVG, no fetch. Returns null on bad times — the
// caller skips the arc instead of crashing.
function SunPathArc({
	sunrise,
	sunset,
	now,
}: {
	sunrise: string;
	sunset: string;
	now: string;
}) {
	const rise = minutesOf(sunrise);
	const set = minutesOf(sunset);
	const n = minutesOf(now);
	if (rise === null || set === null || n === null || set <= rise) return null;

	// viewBox 200x120; horizon y=96, arc center (100,96), radius 78.
	const CX = 100;
	const HY = 96;
	const R = 78;
	const X0 = CX - R;
	const X1 = CX + R;

	const dayLength = set - rise;
	const nightLength = 24 * 60 - dayLength;

	let dotX: number;
	let dotY: number;
	let isNight: boolean;
	if (n >= rise && n <= set) {
		// Day: fraction of the day elapsed maps along the arc.
		const f = (n - rise) / dayLength;
		const theta = Math.PI * (1 - f);
		dotX = CX + R * Math.cos(theta);
		dotY = HY - R * Math.sin(theta);
		isNight = false;
	} else {
		// Night: the sun is below the horizon — a dimmed dot dipping
		// under the baseline, left to right as the night passes.
		const nightElapsed = n > set ? n - set : n + 24 * 60 - set;
		const f = Math.min(1, Math.max(0, nightElapsed / nightLength));
		dotX = X0 + (X1 - X0) * f;
		dotY = HY + 14 * Math.sin(Math.PI * f);
		isNight = true;
	}

	return (
		<svg
			viewBox="0 0 200 120"
			preserveAspectRatio="xMidYMax meet"
			className="h-full w-full"
			aria-hidden
		>
			{/* horizon line */}
			<line
				x1="8"
				y1={HY}
				x2="192"
				y2={HY}
				stroke="#94a3b8"
				strokeWidth="2"
				strokeLinecap="round"
			/>
			{/* the sun's path */}
			<path
				d={`M ${X0} ${HY} A ${R} ${R} 0 0 1 ${X1} ${HY}`}
				fill="none"
				stroke="#f59e0b"
				strokeWidth="2.5"
				strokeLinecap="round"
				opacity={isNight ? 0.4 : 0.9}
			/>
			{/* sunrise / sunset end dots */}
			<circle cx={X0} cy={HY} r="3.5" fill="#fbbf24" />
			<circle cx={X1} cy={HY} r="3.5" fill="#fb923c" />
			{/* the sun, riding the arc (or dimmed below the horizon) */}
			{!isNight && (
				<circle cx={dotX} cy={dotY} r="13" fill="#fde68a" opacity="0.55" />
			)}
			<circle
				cx={dotX}
				cy={dotY}
				r="8"
				fill="#facc15"
				stroke="#f59e0b"
				strokeWidth="1.5"
				opacity={isNight ? 0.35 : 1}
			/>
		</svg>
	);
}

// ---- Sky phase + condition kind ---------------------------------

type SkyPhase = "sunrise" | "day" | "sunset" | "night";

// Derived from local time + isDay (the data has no sunrise/sunset
// fields): morning and evening edges read as sunrise/sunset.
function skyPhase(time: string, isDay: boolean): SkyPhase {
	if (!isDay) return "night";
	const h = parseInt(time.slice(11, 13), 10);
	if (!Number.isFinite(h)) return "day";
	if (h >= 5 && h < 8) return "sunrise";
	if (h >= 17 && h < 20) return "sunset";
	return "day";
}

type ConditionKind =
	| "clear"
	| "partly"
	| "cloudy"
	| "fog"
	| "rain"
	| "snow"
	| "storm";

function conditionKind(code: number): ConditionKind {
	if (code === 0) return "clear";
	if (code === 1 || code === 2) return "partly";
	if (code === 3) return "cloudy";
	if (code === 45 || code === 48) return "fog";
	if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
	if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
	if (code === 95 || code === 96 || code === 99) return "storm";
	return "partly";
}

// Rain intensity tier: 0 none, 1 drizzle, 2 rain, 3 heavy showers.
function rainTier(code: number): number {
	if (code >= 51 && code <= 57) return 1;
	if ((code >= 61 && code <= 67) || code === 95 || code === 96 || code === 99)
		return 2;
	if (code >= 80 && code <= 82) return 3;
	return 0;
}

const SKY: Record<SkyPhase, string> = {
	sunrise:
		"linear-gradient(180deg,#232a52 0%,#7a4a7d 34%,#e56b6f 62%,#ffb26b 82%,#ffd194 100%)",
	day: "linear-gradient(180deg,#1d7fd1 0%,#4aa8e8 45%,#8fd0f5 78%,#cfeeff 100%)",
	sunset:
		"linear-gradient(180deg,#1c2350 0%,#7a2e6d 32%,#d6455f 58%,#ff7e3d 80%,#ffc46b 100%)",
	night: "linear-gradient(180deg,#04081a 0%,#0a1230 55%,#18264f 100%)",
};

// ---- Animation CSS (all transform/opacity only) ------------------

const SCENE_CSS = `
@keyframes wx-fall {
  0% { transform: translateY(-28px); opacity: 0; }
  8% { opacity: 1; }
  92% { opacity: 1; }
  100% { transform: translateY(280px); opacity: 0; }
}
@keyframes wx-snow {
  0% { transform: translate(0,-12px) rotate(0deg); opacity: 0; }
  10% { opacity: 1; }
  50% { transform: translate(14px,130px) rotate(140deg); opacity: 1; }
  90% { opacity: 1; }
  100% { transform: translate(-8px,272px) rotate(260deg); opacity: 0; }
}
@keyframes wx-drift {
  0% { transform: translateX(-32vw); }
  100% { transform: translateX(112vw); }
}
@keyframes wx-fog {
  0% { transform: translateX(-14%); }
  100% { transform: translateX(14%); }
}
@keyframes wx-flash {
  0%, 90% { opacity: 0; }
  91% { opacity: 0.55; }
  92% { opacity: 0.05; }
  94% { opacity: 0.35; }
  95%, 100% { opacity: 0; }
}
@keyframes wx-spin-slow {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
@keyframes wx-twinkle {
  0%, 100% { opacity: 0.25; }
  50% { opacity: 1; }
}
@keyframes wx-glow {
  0%, 100% { transform: scale(1); opacity: 0.75; }
  50% { transform: scale(1.12); opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .wx-anim, .wx-anim * { animation: none !important; }
}
`;

// ---- Scene pieces ------------------------------------------------

function Sun() {
	return (
		<div className="absolute right-6 top-5 h-20 w-20 sm:right-10 sm:top-6">
			<div
				className="wx-anim absolute inset-0 rounded-full"
				style={{
					background:
						"radial-gradient(circle, rgba(255,236,160,0.85) 0%, rgba(255,214,90,0.35) 55%, rgba(255,214,90,0) 75%)",
					animation: "wx-glow 5s ease-in-out infinite",
				}}
			/>
			<svg
				viewBox="0 0 100 100"
				className="wx-anim absolute inset-0 h-full w-full"
				style={{ animation: "wx-spin-slow 36s linear infinite" }}
				aria-hidden
			>
				<circle cx="50" cy="50" r="22" fill="#ffd94d" />
				<g stroke="#ffd94d" strokeWidth="4" strokeLinecap="round">
					<line x1="50" y1="8" x2="50" y2="20" />
					<line x1="50" y1="80" x2="50" y2="92" />
					<line x1="8" y1="50" x2="20" y2="50" />
					<line x1="80" y1="50" x2="92" y2="50" />
					<line x1="20" y1="20" x2="29" y2="29" />
					<line x1="71" y1="71" x2="80" y2="80" />
					<line x1="80" y1="20" x2="71" y2="29" />
					<line x1="29" y1="71" x2="20" y2="80" />
				</g>
			</svg>
		</div>
	);
}

function Moon() {
	return (
		<div className="absolute right-8 top-6 h-16 w-16 sm:right-12">
			<div
				className="absolute inset-0 rounded-full"
				style={{
					background:
						"radial-gradient(circle, rgba(226,232,255,0.5) 0%, rgba(226,232,255,0) 70%)",
				}}
			/>
			<svg viewBox="0 0 24 24" className="absolute inset-0 h-full w-full" aria-hidden>
				<path
					d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"
					fill="#e8ecff"
				/>
			</svg>
		</div>
	);
}

function Stars() {
	const dots = Array.from({ length: 26 }, (_, i) => i);
	return (
		<div className="absolute inset-0" aria-hidden>
			{dots.map((i) => (
				<span
					key={i}
					className="wx-anim absolute rounded-full bg-white"
					style={{
						left: `${prand(i, 1) * 96}%`,
						top: `${prand(i, 2) * 55}%`,
						width: 1 + prand(i, 3) * 2,
						height: 1 + prand(i, 3) * 2,
						animation: `wx-twinkle ${2 + prand(i, 4) * 3}s ease-in-out ${-prand(i, 5) * 4}s infinite`,
					}}
				/>
			))}
		</div>
	);
}

function Cloud({ top, duration, delay, scale, opacity }: {
	top: string;
	duration: number;
	delay: number;
	scale: number;
	opacity: number;
}) {
	return (
		<div
			className="wx-anim absolute"
			style={{
				top,
				left: 0,
				animation: `wx-drift ${duration}s linear ${delay}s infinite`,
				opacity,
			}}
			aria-hidden
		>
			<div
				className="relative h-8 rounded-full bg-white/90"
				style={{ width: 110 * scale, transform: `scale(${scale})` }}
			>
				<div className="absolute -top-4 left-4 h-9 w-9 rounded-full bg-white/90" />
				<div className="absolute -top-6 left-11 h-11 w-11 rounded-full bg-white/90" />
				<div className="absolute -top-3 right-4 h-8 w-8 rounded-full bg-white/90" />
			</div>
		</div>
	);
}

function Clouds({ dense }: { dense?: boolean }) {
	return (
		<div className="absolute inset-0 overflow-hidden" aria-hidden>
			<Cloud top="12%" duration={70} delay={-20} scale={1} opacity={0.9} />
			<Cloud top="30%" duration={95} delay={-60} scale={0.7} opacity={0.75} />
			<Cloud top="6%" duration={85} delay={-45} scale={0.85} opacity={0.7} />
			{dense && (
				<>
					<Cloud top="44%" duration={60} delay={-10} scale={1.15} opacity={0.95} />
					<Cloud top="20%" duration={78} delay={-70} scale={0.6} opacity={0.8} />
				</>
			)}
		</div>
	);
}

function Rain({ tier }: { tier: number }) {
	if (tier === 0) return null;
	const count = tier === 1 ? 26 : tier === 2 ? 55 : 90;
	const base = tier === 1 ? 1.15 : tier === 2 ? 0.85 : 0.62;
	const drops = Array.from({ length: count }, (_, i) => i);
	return (
		<div className="absolute inset-0 overflow-hidden" aria-hidden>
			{drops.map((i) => {
				const dur = base * (0.8 + prand(i, 3) * 0.4);
				return (
					<span
						key={i}
						className="wx-anim absolute top-0"
						style={{
							left: `${prand(i, 1) * 100}%`,
							width: 1.5,
							height: tier === 3 ? 26 : 18,
							background:
								"linear-gradient(to bottom, rgba(255,255,255,0), rgba(220,240,255,0.85))",
							animation: `wx-fall ${dur}s linear ${-prand(i, 2) * dur}s infinite`,
						}}
					/>
				);
			})}
		</div>
	);
}

function Snow() {
	const flakes = Array.from({ length: 42 }, (_, i) => i);
	return (
		<div className="absolute inset-0 overflow-hidden" aria-hidden>
			{flakes.map((i) => {
				const dur = 6 + prand(i, 3) * 4;
				const size = 2 + prand(i, 4) * 4;
				return (
					<span
						key={i}
						className="wx-anim absolute rounded-full bg-white"
						style={{
							left: `${prand(i, 1) * 100}%`,
							top: -12,
							width: size,
							height: size,
							opacity: 0.9,
							animation: `wx-snow ${dur}s linear ${-prand(i, 2) * dur}s infinite`,
						}}
					/>
				);
			})}
		</div>
	);
}

function Fog() {
	return (
		<div className="absolute inset-0 overflow-hidden" aria-hidden>
			{[18, 46, 72].map((top, i) => (
				<div
					key={i}
					className="wx-anim absolute h-10 w-[130%] rounded-full"
					style={{
						top: `${top}%`,
						left: "-15%",
						background:
							"linear-gradient(90deg, rgba(255,255,255,0), rgba(255,255,255,0.55) 35%, rgba(255,255,255,0.55) 65%, rgba(255,255,255,0))",
						filter: "blur(6px)",
						animation: `wx-fog ${26 + i * 9}s ease-in-out ${-i * 7}s infinite alternate`,
					}}
				/>
			))}
		</div>
	);
}

function Lightning() {
	return (
		<div
			className="wx-anim pointer-events-none absolute inset-0 bg-white"
			style={{ animation: "wx-flash 8s linear infinite", opacity: 0 }}
			aria-hidden
		/>
	);
}

// ---- The card ----------------------------------------------------

export default function WeatherCard({ data }: { data: WeatherResult }) {
	const cur = data.current;
	const phase = skyPhase(cur.time, cur.isDay);
	const kind = conditionKind(cur.weatherCode);
	const tier = rainTier(cur.weatherCode);
	// The sun & wind box renders only if at least one of its values
	// exists; otherwise the 7-day forecast goes back to full width.
	const hasSunWind =
		data.sunrise !== null ||
		data.sunset !== null ||
		cur.windGusts !== null;

	return (
		<div className="w-full rounded-[28px] bg-slate-900 dark:bg-neutral-900 p-2.5 sm:p-3 shadow-lg flex flex-col gap-2.5">
			<style>{SCENE_CSS}</style>

			{/* Animated scene: sky by time of day, weather on top */}
			<div
				className="relative h-60 w-full overflow-hidden rounded-3xl sm:h-64"
				style={{ background: SKY[phase] }}
			>
				{phase === "night" && <Stars />}
				{phase !== "night" && kind !== "cloudy" && kind !== "fog" && <Sun />}
				{phase === "night" && <Moon />}
				{(kind === "partly" || kind === "cloudy") && (
					<Clouds dense={kind === "cloudy"} />
				)}
				{kind === "fog" && <Fog />}
				{(kind === "rain" || kind === "storm") && <Rain tier={tier} />}
				{kind === "snow" && <Snow />}
				{kind === "storm" && <Lightning />}

				{/* Legibility gradient at the bottom */}
				<div
					className="pointer-events-none absolute inset-x-0 bottom-0 h-28"
					style={{
						background:
							"linear-gradient(to top, rgba(0,0,0,0.45), rgba(0,0,0,0))",
					}}
				/>

				{/* Location + current conditions, over the scene */}
				<div className="absolute inset-x-0 top-0 p-5 text-white">
					<p
						className="text-sm font-medium"
						style={{ textShadow: "0 1px 6px rgba(0,0,0,0.45)" }}
					>
						{data.location.label}
					</p>
				</div>
				<div className="absolute inset-x-0 bottom-0 flex items-end gap-3 p-5 text-white">
					<div
						className="text-6xl font-black leading-none"
						style={{ textShadow: "0 2px 10px rgba(0,0,0,0.45)" }}
					>
						{Math.round(cur.temperature)}°
					</div>
					<div className="pb-1">
						<div
							className="flex items-center gap-1.5 text-lg font-semibold leading-tight"
							style={{ textShadow: "0 1px 6px rgba(0,0,0,0.5)" }}
						>
							<WeatherIcon code={cur.weatherCode} isDay={cur.isDay} size={22} />
							{cur.condition}
						</div>
						<div
							className="text-sm text-white/85"
							style={{ textShadow: "0 1px 6px rgba(0,0,0,0.5)" }}
						>
							Feels like {Math.round(cur.feelsLike)}°F
						</div>
					</div>
				</div>
			</div>

			{/* Current details — grey panel, colorful stat icons */}
			<div className="rounded-2xl bg-neutral-100 dark:bg-neutral-600 p-5">
				<div className="grid grid-cols-2 gap-x-4 gap-y-4 text-sm sm:grid-cols-3">
					<div className="flex items-start gap-2.5">
						<StatIcon kind="feels" />
						<div>
							<div className="text-neutral-500 dark:text-neutral-300">Feels like</div>
							<div className="font-semibold text-base">
								{Math.round(cur.feelsLike)}°F
							</div>
						</div>
					</div>
					<div className="flex items-start gap-2.5">
						<StatIcon kind="humidity" />
						<div>
							<div className="text-neutral-500 dark:text-neutral-300">Humidity</div>
							<div className="font-semibold text-base">{cur.humidity}%</div>
						</div>
					</div>
					<div className="flex items-start gap-2.5">
						<StatIcon kind="wind" />
						<div>
							<div className="text-neutral-500 dark:text-neutral-300">Wind</div>
							<div className="font-semibold text-base">
								{Math.round(cur.windSpeed)} mph {compass(cur.windDirection)}
							</div>
						</div>
					</div>
					<div className="flex items-start gap-2.5">
						<StatIcon kind="precip" />
						<div>
							<div className="text-neutral-500 dark:text-neutral-300">Precipitation</div>
							<div className="font-semibold text-base">
								{cur.precipitation.toFixed(2)} in
							</div>
						</div>
					</div>
					<div className="flex items-start gap-2.5">
						<StatIcon kind="cloud" />
						<div>
							<div className="text-neutral-500 dark:text-neutral-300">Cloud cover</div>
							<div className="font-semibold text-base">{cur.cloudCover}%</div>
						</div>
					</div>
					<div className="flex items-start gap-2.5">
						<WeatherIcon code={cur.weatherCode} isDay={cur.isDay} size={20} />
						<div>
							<div className="text-neutral-500 dark:text-neutral-300">Condition</div>
							<div className="font-semibold text-base">{cur.condition}</div>
						</div>
					</div>
				</div>
			</div>

			{/* Air-quality strip (Justin's 2026-12-04 "Both" pick): the
			    weather card carries a compact AQI line — the current
			    US AQI + category + PM2.5 — so the air is visible
			    without opening a separate card. Only renders when the
			    route attached air-quality data; a failed fetch just
			    leaves it out. */}
			{data.airQuality && (
				<div className="rounded-2xl bg-neutral-100 dark:bg-neutral-600 px-5 py-3.5">
					<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
						<span className="text-neutral-500 dark:text-neutral-300">
							Air quality
						</span>
						<span
							className="inline-block h-3 w-3 rounded-full"
							style={{ background: aqiCategory(data.airQuality.current.usAqi).color }}
							aria-hidden
						/>
						<span className="font-semibold text-base text-neutral-900 dark:text-white">
							{data.airQuality.current.usAqi} ·{" "}
							{aqiCategory(data.airQuality.current.usAqi).label}
						</span>
						{data.airQuality.current.pm25 !== null && (
							<span className="text-neutral-600 dark:text-neutral-200">
								PM2.5 {data.airQuality.current.pm25} µg/m³
							</span>
						)}
					</div>
				</div>
			)}

			{/* Next 12 hours — no color bar; just the strip: time, colorful
			    icon, temp, precip chance. */}
			{data.hourly.length > 0 && (
				<div className="rounded-2xl bg-neutral-100 dark:bg-neutral-600 p-5">
					<p className="text-sm font-semibold mb-3">Next 12 hours</p>
					<div className="flex gap-2 overflow-x-auto pb-1">
						{data.hourly.map((h) => (
							<div
								key={h.time}
								className="flex shrink-0 w-14 flex-col items-center gap-1 rounded-xl bg-neutral-200 dark:bg-neutral-500/60 px-1 py-2.5 text-center"
							>
								<span className="text-xs text-neutral-500 dark:text-neutral-300">
									{hourLabel(h.time)}
								</span>
								<WeatherIcon code={h.weatherCode} isDay={cur.isDay} size={26} />
								<span className="text-sm font-semibold">
									{Math.round(h.temperature)}°
								</span>
								{h.precipitationProbability !== null && (
									<span className="text-[11px] font-medium text-sky-600 dark:text-sky-300">
										{h.precipitationProbability}%
									</span>
								)}
							</div>
						))}
					</div>
				</div>
			)}

			{/* Bottom row: 7-day forecast (half width) + a Sun & wind
			    box beside it. The 7-day rows are compact here (day,
			    icon, low / high) so they fit the half width; precip
			    chance shows on wider screens. The Sun & wind box
			    holds the true sunrise/sunset times and the current
			    wind gusts, plus a sun-path arc that fills the empty
			    space below the rows so the box matches the 7-day
			    box's height. If none of those exist, the 7-day goes
			    back to full width. */}
			{data.daily.length > 0 && (
				<div className={hasSunWind ? "flex gap-2.5" : ""}>
					<div
						className={`rounded-2xl bg-neutral-100 dark:bg-neutral-600 p-4 ${
							hasSunWind ? "flex-1 min-w-0" : ""
						}`}
					>
						<p className="text-sm font-semibold mb-2">7-day forecast</p>
						{data.daily.map((d, i) => (
							<div
								key={d.date}
								className="flex items-center gap-2 py-2 border-t border-neutral-300 dark:border-neutral-500 first:border-t-0"
							>
								<span className="w-10 shrink-0 text-xs font-medium">
									{dayLabel(d.date, i)}
								</span>
								<WeatherIcon code={d.weatherCode} size={20} />
								{d.precipitationProbabilityMax !== null && (
									<span className="hidden sm:flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-300">
										<svg width="12" height="12" viewBox="0 0 24 24" aria-hidden>
											<path
												d="M12 2.5c3 3.6 6 6.9 6 10.2a6 6 0 1 1-12 0c0-3.3 3-6.6 6-10.2z"
												fill="#38bdf8"
											/>
										</svg>
										{d.precipitationProbabilityMax}%
									</span>
								)}
								<span className="text-xs ml-auto whitespace-nowrap">
									<span className="text-neutral-400 dark:text-neutral-300">
										{Math.round(d.tempMin)}°
									</span>
									{" / "}
									<span className="font-semibold">{Math.round(d.tempMax)}°</span>
								</span>
							</div>
						))}
					</div>
					{hasSunWind && (
						<div className="flex-1 min-w-0 rounded-2xl bg-neutral-100 dark:bg-neutral-600 p-4 flex flex-col">
							<p className="text-sm font-semibold mb-2">Sun & wind</p>
							{data.sunrise && (
								<div className="flex items-center gap-2.5 py-2 border-t border-neutral-300 dark:border-neutral-500 first:border-t-0">
									<SunEventIcon kind="rise" />
									<span className="text-xs text-neutral-500 dark:text-neutral-300">
										Sunrise
									</span>
									<span className="text-sm font-semibold ml-auto whitespace-nowrap">
										{timeLabel(data.sunrise)}
									</span>
								</div>
							)}
							{data.sunset && (
								<div className="flex items-center gap-2.5 py-2 border-t border-neutral-300 dark:border-neutral-500 first:border-t-0">
									<SunEventIcon kind="set" />
									<span className="text-xs text-neutral-500 dark:text-neutral-300">
										Sunset
									</span>
									<span className="text-sm font-semibold ml-auto whitespace-nowrap">
										{timeLabel(data.sunset)}
									</span>
								</div>
							)}
							{cur.windGusts !== null && (
								<div className="flex items-center gap-2.5 py-2 border-t border-neutral-300 dark:border-neutral-500 first:border-t-0">
									<GustIcon />
									<span className="text-xs text-neutral-500 dark:text-neutral-300">
										Wind gusts
									</span>
									<span className="text-sm font-semibold ml-auto whitespace-nowrap">
										{Math.round(cur.windGusts)} mph
									</span>
								</div>
							)}
							{/* Sun-path arc: fills the empty space below the
							    rows so this box matches the 7-day box's
							    height. Sunrise time at the left end, sunset
							    at the right; the sun dot rides the arc by
							    the current time. Skipped if sunrise/sunset
							    are missing. */}
							{data.sunrise && data.sunset && (
								<div className="mt-2 flex-1 min-h-[84px] flex flex-col">
									<div className="flex-1 min-h-0">
										<SunPathArc
											sunrise={data.sunrise}
											sunset={data.sunset}
											now={cur.time}
										/>
									</div>
									<div className="flex justify-between text-[11px] font-medium text-neutral-500 dark:text-neutral-300">
										<span>{timeLabel(data.sunrise)}</span>
										<span>{timeLabel(data.sunset)}</span>
									</div>
								</div>
							)}
						</div>
					)}
				</div>
			)}

			<p className="text-xs text-neutral-500 dark:text-neutral-300 px-1">
				Weather data: Open-Meteo
			</p>
		</div>
	);
}
