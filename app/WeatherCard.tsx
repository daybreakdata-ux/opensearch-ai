// Dynamic weather card (redesign 2026-12-03, modeled on the
// Dynamic Weather Card from SmartHomeScene's top-10 list, Justin's
// pick): the sky follows the time of day — sunrise, bright daylight,
// sunset, night — and real animations play out the current weather
// on top of it: rain at an intensity matched to the conditions,
// drifting snow, rolling fog, lightning during storms, drifting
// clouds. Below the scene: current conditions, the hourly forecast
// as a color bar (each hour colored by its condition, per the
// Hourly Weather Card in the same article), and the 7-day forecast.
// Colors come from the weather itself, not the Orion palette —
// Justin's explicit instruction: visual appeal over matching Orion.
// All animations are CSS transforms/opacity (GPU-friendly) so it
// stays smooth on a phone. No animation library, no data changes:
// the card renders from the WeatherResult shape lib/weather.ts
// already sends (no sunrise/sunset or wind gusts in that shape, so
// the sky phase is derived from local time + isDay).
import type { WeatherResult } from "@/lib/weather";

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

// Deterministic pseudo-random from an index — no Math.random(), so
// the server render and the client render agree (no hydration
// mismatch) and the animation layout is stable.
function prand(i: number, seed: number): number {
	const x = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
	return x - Math.floor(x);
}

// Condition icon by WMO code — small inline SVGs, no emoji.
function WeatherIcon({
	code,
	isDay,
	size = 24,
}: {
	code: number;
	isDay?: boolean;
	size?: number;
}) {
	const stroke = "currentColor";
	const common = {
		width: size,
		height: size,
		viewBox: "0 0 24 24",
		fill: "none",
		stroke,
		strokeWidth: 1.8,
		strokeLinecap: "round" as const,
		strokeLinejoin: "round" as const,
		"aria-hidden": true,
	};
	if (code === 0) {
		return isDay === false ? (
			<svg {...common}>
				<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
			</svg>
		) : (
			<svg {...common}>
				<circle cx="12" cy="12" r="4" />
				<path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
			</svg>
		);
	}
	if (code === 1 || code === 2) {
		return (
			<svg {...common}>
				<path d="M12 3a4 4 0 0 0-3.6 2.3A4.5 4.5 0 0 0 7 14h9a3.5 3.5 0 0 0 .6-6.94A4.5 4.5 0 0 0 12 3z" opacity="0.45" />
				<circle cx="9" cy="9" r="2.5" />
				<path d="M9 3.5v1M9 13.5v1M3.5 9h1M13.5 9h1" />
			</svg>
		);
	}
	if (code === 3 || code === 45 || code === 48) {
		return (
			<svg {...common}>
				<path d="M17.5 19a4.5 4.5 0 0 0 .42-8.98 6 6 0 0 0-11.7 1.62A4 4 0 0 0 7 19h10.5z" />
				{(code === 45 || code === 48) && (
					<path d="M8 22h8M10 25h4" opacity="0.7" />
				)}
			</svg>
		);
	}
	if ((code >= 51 && code <= 57) || (code >= 61 && code <= 67) || (code >= 80 && code <= 82)) {
		return (
			<svg {...common}>
				<path d="M17.5 14a4.5 4.5 0 0 0 .42-8.98 6 6 0 0 0-11.7 1.62A4 4 0 0 0 7 14h10.5z" />
				<path d="M8 18l-1 2.5M12 18l-1 2.5M16 18l-1 2.5" />
			</svg>
		);
	}
	if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
		return (
			<svg {...common}>
				<path d="M17.5 14a4.5 4.5 0 0 0 .42-8.98 6 6 0 0 0-11.7 1.62A4 4 0 0 0 7 14h10.5z" />
				<path d="M8 18v2M12 18v2M16 18v2" />
				<path d="M7 19l2-1M11 19l2-1M15 19l2-1" opacity="0.7" />
			</svg>
		);
	}
	return (
		<svg {...common}>
			<path d="M17.5 14a4.5 4.5 0 0 0 .42-8.98 6 6 0 0 0-11.7 1.62A4 4 0 0 0 7 14h10.5z" />
			<path d="M12 15l-2.5 4h2l-1 3.5L14 18h-2l1-3z" fill="currentColor" stroke="none" />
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

// Color of one hourly segment in the color bar, by condition.
function hourColor(code: number): string {
	const kind = conditionKind(code);
	switch (kind) {
		case "clear":
			return "#fbbf24";
		case "partly":
			return "#fcd34d";
		case "cloudy":
			return "#64748b";
		case "fog":
			return "#94a3b8";
		case "rain":
			return "#38bdf8";
		case "snow":
			return "#bae6fd";
		case "storm":
			return "#a78bfa";
	}
}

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

	const weekMin = Math.min(...data.daily.map((d) => d.tempMin), cur.temperature);
	const weekMax = Math.max(...data.daily.map((d) => d.tempMax), cur.temperature);
	const span = Math.max(weekMax - weekMin, 1);

	return (
		<div className="w-full flex flex-col gap-4">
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
							className="text-lg font-semibold leading-tight"
							style={{ textShadow: "0 1px 6px rgba(0,0,0,0.5)" }}
						>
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

			{/* Current details */}
			<div className="rounded-2xl border border-neutral-200 dark:border-neutral-700 bg-white/70 dark:bg-neutral-900/70 backdrop-blur p-5">
				<div className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
					<div>
						<div className="text-neutral-500 dark:text-neutral-400">Feels like</div>
						<div className="font-semibold text-base">
							{Math.round(cur.feelsLike)}°F
						</div>
					</div>
					<div>
						<div className="text-neutral-500 dark:text-neutral-400">Humidity</div>
						<div className="font-semibold text-base">{cur.humidity}%</div>
					</div>
					<div>
						<div className="text-neutral-500 dark:text-neutral-400">Wind</div>
						<div className="font-semibold text-base">
							{Math.round(cur.windSpeed)} mph {compass(cur.windDirection)}
						</div>
					</div>
					<div>
						<div className="text-neutral-500 dark:text-neutral-400">Precipitation</div>
						<div className="font-semibold text-base">
							{cur.precipitation.toFixed(2)} in
						</div>
					</div>
					<div>
						<div className="text-neutral-500 dark:text-neutral-400">Cloud cover</div>
						<div className="font-semibold text-base">{cur.cloudCover}%</div>
					</div>
					<div>
						<div className="text-neutral-500 dark:text-neutral-400">Condition</div>
						<div className="flex items-center gap-1.5 font-semibold text-base">
							<span className="text-cyan-600 dark:text-cyan-400">
								<WeatherIcon code={cur.weatherCode} isDay={cur.isDay} size={18} />
							</span>
							{cur.condition}
						</div>
					</div>
				</div>
			</div>

			{/* Next 12 hours — condition color bar + strip */}
			{data.hourly.length > 0 && (
				<div className="rounded-2xl border border-neutral-200 dark:border-neutral-700 bg-white/70 dark:bg-neutral-900/70 backdrop-blur p-5">
					<p className="text-sm font-semibold mb-3">Next 12 hours</p>
					<div className="flex h-2.5 w-full overflow-hidden rounded-full">
						{data.hourly.map((h) => (
							<div
								key={h.time}
								className="h-full flex-1"
								style={{ background: hourColor(h.weatherCode) }}
								title={`${hourLabel(h.time)} — ${h.condition}`}
							/>
						))}
					</div>
					<div className="mt-3 flex gap-4 overflow-x-auto pb-1">
						{data.hourly.map((h) => (
							<div
								key={h.time}
								className="flex shrink-0 flex-col items-center gap-1 text-center w-12"
							>
								<span className="text-xs text-neutral-500 dark:text-neutral-400">
									{hourLabel(h.time)}
								</span>
								<span className="text-cyan-600 dark:text-cyan-400">
									<WeatherIcon code={h.weatherCode} isDay={cur.isDay} size={22} />
								</span>
								<span className="text-sm font-semibold">
									{Math.round(h.temperature)}°
								</span>
								{h.precipitationProbability !== null && (
									<span className="text-[11px] text-sky-600 dark:text-sky-400">
										{h.precipitationProbability}%
									</span>
								)}
							</div>
						))}
					</div>
				</div>
			)}

			{/* 7-day forecast with temperature range bars */}
			{data.daily.length > 0 && (
				<div className="rounded-2xl border border-neutral-200 dark:border-neutral-700 bg-white/70 dark:bg-neutral-900/70 backdrop-blur p-5">
					<p className="text-sm font-semibold mb-2">7-day forecast</p>
					{data.daily.map((d, i) => {
						const left = ((d.tempMin - weekMin) / span) * 100;
						const width = Math.max(((d.tempMax - d.tempMin) / span) * 100, 4);
						return (
							<div
								key={d.date}
								className="flex items-center gap-3 py-2 border-t border-neutral-200/70 dark:border-neutral-700/70 first:border-t-0"
							>
								<span className="w-14 text-sm font-medium">{dayLabel(d.date, i)}</span>
								<span className="text-cyan-600 dark:text-cyan-400">
									<WeatherIcon code={d.weatherCode} size={20} />
								</span>
								<span className="hidden text-sm text-neutral-600 dark:text-neutral-300 truncate sm:block w-24">
									{d.condition}
								</span>
								<span className="relative h-1.5 flex-1 rounded-full bg-neutral-200 dark:bg-neutral-700">
									<span
										className="absolute top-0 h-full rounded-full"
										style={{
											left: `${left}%`,
											width: `${width}%`,
											background:
												"linear-gradient(90deg,#fbbf24,#fb923c,#f43f5e)",
										}}
									/>
								</span>
								{d.precipitationProbabilityMax !== null && (
									<span className="text-xs text-sky-600 dark:text-sky-400 w-9 text-right">
										{d.precipitationProbabilityMax}%
									</span>
								)}
								<span className="text-sm w-20 text-right">
									<span className="text-neutral-400 dark:text-neutral-500">
										{Math.round(d.tempMin)}°
									</span>
									{" / "}
									<span className="font-semibold">{Math.round(d.tempMax)}°</span>
								</span>
							</div>
						);
					})}
				</div>
			)}

			<p className="text-xs text-neutral-400 dark:text-neutral-500">
				Weather data: Open-Meteo
			</p>
		</div>
	);
}
