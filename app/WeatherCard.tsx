// Weather card (Justin's 2026-12-03 request, intent router part 1):
// the dedicated result for a weather question — a structured card from
// Open-Meteo, NOT a model-written answer and NOT the normal sources
// list. Current conditions up top, the next 12 hours as a scrollable
// strip, the 7-day forecast below. Shows which location the weather is
// for; the data source is credited at the bottom.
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

// Condition icon by WMO code — small inline SVGs in the app's cyan,
// no emoji. Day/night only matters for a clear sky.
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
		// Clear sky: sun by day, moon by night.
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
		// Mainly clear / partly cloudy: sun behind a small cloud.
		return (
			<svg {...common}>
				<path d="M12 3a4 4 0 0 0-3.6 2.3A4.5 4.5 0 0 0 7 14h9a3.5 3.5 0 0 0 .6-6.94A4.5 4.5 0 0 0 12 3z" opacity="0.45" />
				<circle cx="9" cy="9" r="2.5" />
				<path d="M9 3.5v1M9 13.5v1M3.5 9h1M13.5 9h1" />
			</svg>
		);
	}
	if (code === 3 || code === 45 || code === 48) {
		// Overcast / fog: cloud (fog adds lines below).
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
		// Drizzle / rain / rain showers: cloud with rain drops.
		return (
			<svg {...common}>
				<path d="M17.5 14a4.5 4.5 0 0 0 .42-8.98 6 6 0 0 0-11.7 1.62A4 4 0 0 0 7 14h10.5z" />
				<path d="M8 18l-1 2.5M12 18l-1 2.5M16 18l-1 2.5" />
			</svg>
		);
	}
	if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
		// Snow: cloud with snowflakes.
		return (
			<svg {...common}>
				<path d="M17.5 14a4.5 4.5 0 0 0 .42-8.98 6 6 0 0 0-11.7 1.62A4 4 0 0 0 7 14h10.5z" />
				<path d="M8 18v2M12 18v2M16 18v2" />
				<path d="M7 19l2-1M11 19l2-1M15 19l2-1" opacity="0.7" />
			</svg>
		);
	}
	// Thunderstorm (95, 96, 99): cloud with a bolt.
	return (
		<svg {...common}>
			<path d="M17.5 14a4.5 4.5 0 0 0 .42-8.98 6 6 0 0 0-11.7 1.62A4 4 0 0 0 7 14h10.5z" />
			<path d="M12 15l-2.5 4h2l-1 3.5L14 18h-2l1-3z" fill="currentColor" stroke="none" />
		</svg>
	);
}

export default function WeatherCard({ data }: { data: WeatherResult }) {
	const cur = data.current;
	return (
		<div className="w-full flex flex-col gap-4">
			{/* Current conditions */}
			<div className="rounded-2xl border border-neutral-200 dark:border-neutral-700 bg-white/70 dark:bg-neutral-900/70 backdrop-blur p-5">
				<p className="text-sm font-medium text-neutral-500 dark:text-neutral-400">
					Weather for {data.location.label}
				</p>
				<div className="mt-2 flex items-center gap-4">
					<span className="text-cyan-600 dark:text-cyan-400">
						<WeatherIcon code={cur.weatherCode} isDay={cur.isDay} size={56} />
					</span>
					<div>
						<div className="text-5xl font-black leading-none">
							{Math.round(cur.temperature)}°
						</div>
						<div className="mt-1 text-base font-medium text-neutral-700 dark:text-neutral-200">
							{cur.condition}
						</div>
					</div>
				</div>
				<div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
					<div>
						<span className="text-neutral-500 dark:text-neutral-400">Feels like </span>
						<span className="font-semibold">{Math.round(cur.feelsLike)}°F</span>
					</div>
					<div>
						<span className="text-neutral-500 dark:text-neutral-400">Humidity </span>
						<span className="font-semibold">{cur.humidity}%</span>
					</div>
					<div>
						<span className="text-neutral-500 dark:text-neutral-400">Wind </span>
						<span className="font-semibold">
							{Math.round(cur.windSpeed)} mph {compass(cur.windDirection)}
						</span>
					</div>
					<div>
						<span className="text-neutral-500 dark:text-neutral-400">Precipitation </span>
						<span className="font-semibold">{cur.precipitation.toFixed(2)} in</span>
					</div>
					<div>
						<span className="text-neutral-500 dark:text-neutral-400">Cloud cover </span>
						<span className="font-semibold">{cur.cloudCover}%</span>
					</div>
				</div>
			</div>

			{/* Next 12 hours */}
			{data.hourly.length > 0 && (
				<div className="rounded-2xl border border-neutral-200 dark:border-neutral-700 bg-white/70 dark:bg-neutral-900/70 backdrop-blur p-5">
					<p className="text-sm font-semibold mb-3">Next 12 hours</p>
					<div className="flex gap-4 overflow-x-auto pb-1">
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

			{/* 7-day forecast */}
			{data.daily.length > 0 && (
				<div className="rounded-2xl border border-neutral-200 dark:border-neutral-700 bg-white/70 dark:bg-neutral-900/70 backdrop-blur p-5">
					<p className="text-sm font-semibold mb-2">7-day forecast</p>
					{data.daily.map((d, i) => (
						<div
							key={d.date}
							className="flex items-center gap-3 py-2 border-t border-neutral-200/70 dark:border-neutral-700/70 first:border-t-0"
						>
							<span className="w-14 text-sm font-medium">{dayLabel(d.date, i)}</span>
							<span className="text-cyan-600 dark:text-cyan-400">
								<WeatherIcon code={d.weatherCode} size={20} />
							</span>
							<span className="flex-1 text-sm text-neutral-600 dark:text-neutral-300 truncate">
								{d.condition}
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
					))}
				</div>
			)}

			<p className="text-xs text-neutral-400 dark:text-neutral-500">
				Weather data: Open-Meteo
			</p>
		</div>
	);
}
