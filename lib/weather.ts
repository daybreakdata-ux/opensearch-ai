// Weather data for the intent router (Justin's 2026-12-03 request):
// Open-Meteo, free with no API key and no account. Current conditions
// + hourly + 7-day forecast, Fahrenheit + mph (Justin is in the US).
// Short cache (~10 min, keyed by rounded coordinates so GPS jitter
// doesn't bust it); failures are never cached and the caller falls back
// to the normal Tavily + Gemini search.
import { cacheGet, cacheSet } from "./kv-cache";
import type { AirQualityResult } from "./air-quality";

export interface WeatherCoords {
	lat: number;
	lon: number;
}

export interface WeatherHour {
	/** Local ISO hour, e.g. "2026-12-03T14:00" (location timezone). */
	time: string;
	temperature: number;
	weatherCode: number;
	condition: string;
	precipitationProbability: number | null;
}

export interface WeatherDay {
	/** Local ISO date, e.g. "2026-12-03" (location timezone). */
	date: string;
	weatherCode: number;
	condition: string;
	tempMax: number;
	tempMin: number;
	precipitationProbabilityMax: number | null;
}

export interface WeatherResult {
	query: string;
	location: { label: string; latitude: number; longitude: number };
	current: {
		time: string;
		temperature: number;
		feelsLike: number;
		humidity: number;
		windSpeed: number;
		windDirection: number;
		windGusts: number | null;
		precipitation: number;
		weatherCode: number;
		condition: string;
		isDay: boolean;
		cloudCover: number;
	};
	hourly: WeatherHour[];
	daily: WeatherDay[];
	/** Today's sunrise/sunset, local ISO (e.g. "2026-12-03T07:42"). */
	sunrise: string | null;
	sunset: string | null;
	/** Air quality for the same spot, attached by the route (Justin's
	 * 2026-12-04 "Both" pick) so the weather card can show an AQI
	 * strip. Null/absent when the air-quality fetch failed — the
	 * weather card renders without the strip. */
	airQuality?: AirQualityResult | null;
	fetchedAt: number;
}

const WEATHER_TTL_SECONDS = 600; // 10 minutes
const GEOCODE_TTL_SECONDS = 7 * 24 * 3600; // 7 days
const FETCH_TIMEOUT_MS = 10000;

// No location at all (never set one, GPS denied, geocode failed):
// fall back to Kokomo — the app's user lives there — and say so in
// the card, so the weather is never silently for somewhere else.
const DEFAULT_LOCATION = {
	label: "Kokomo, Indiana, United States",
	latitude: 40.4864,
	longitude: -86.1336,
};

// WMO weather codes (Open-Meteo) to plain-English conditions.
export function weatherCondition(code: number): string {
	if (code === 0) return "Clear sky";
	if (code === 1) return "Mainly clear";
	if (code === 2) return "Partly cloudy";
	if (code === 3) return "Overcast";
	if (code === 45 || code === 48) return "Fog";
	if (code >= 51 && code <= 55) return "Drizzle";
	if (code === 56 || code === 57) return "Freezing drizzle";
	if (code >= 61 && code <= 65) return "Rain";
	if (code === 66 || code === 67) return "Freezing rain";
	if (code >= 71 && code <= 75) return "Snow";
	if (code === 77) return "Snow grains";
	if (code >= 80 && code <= 82) return "Rain showers";
	if (code === 85 || code === 86) return "Snow showers";
	if (code === 95) return "Thunderstorm";
	if (code === 96 || code === 99) return "Thunderstorm with hail";
	return "Unknown";
}

export function validCoords(
	coords: unknown,
): WeatherCoords | null {
	if (!coords || typeof coords !== "object") return null;
	const { lat, lon } = coords as { lat?: unknown; lon?: unknown };
	if (typeof lat !== "number" || typeof lon !== "number") return null;
	if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
	if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
	return { lat, lon };
}

// Geocode a "City, State, Country" label to coordinates via
// OpenStreetMap Nominatim — free, no key (same service the reverse
// route already uses). Cached for 7 days; a label rarely moves.
// Exported so the air-quality router (lib/air-quality.ts) can reuse
// the same location resolution instead of duplicating it.
export async function geocodeLabel(label: string): Promise<WeatherCoords | null> {
	const key = `os:geocode:${label.trim().toLowerCase()}`;
	const cached = await cacheGet<WeatherCoords>(key);
	if (cached) return cached;
	try {
		const res = await fetch(
			`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(label)}`,
			{
				headers: {
					"User-Agent": "OpenSearch (https://opensearch-ai.vercel.app)",
					Accept: "application/json",
				},
				signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
			},
		);
		if (!res.ok) return null;
		const rows = (await res.json()) as Array<{ lat?: string; lon?: string }>;
		const row = rows?.[0];
		const lat = Number(row?.lat);
		const lon = Number(row?.lon);
		if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
		const coords = { lat, lon };
		await cacheSet(key, coords, GEOCODE_TTL_SECONDS);
		return coords;
	} catch {
		return null;
	}
}

interface OpenMeteoResponse {
	current?: {
		time?: string;
		temperature_2m?: number;
		relative_humidity_2m?: number;
		apparent_temperature?: number;
		is_day?: number;
		precipitation?: number;
		weather_code?: number;
		cloud_cover?: number;
		wind_speed_10m?: number;
		wind_direction_10m?: number;
		wind_gusts_10m?: number;
	};
	hourly?: {
		time?: string[];
		temperature_2m?: (number | null)[];
		precipitation_probability?: (number | null)[];
		weather_code?: (number | null)[];
	};
	daily?: {
		time?: string[];
		weather_code?: (number | null)[];
		temperature_2m_max?: (number | null)[];
		temperature_2m_min?: (number | null)[];
		precipitation_probability_max?: (number | null)[];
		sunrise?: string[];
		sunset?: string[];
	};
}

async function fetchOpenMeteo(
	coords: WeatherCoords,
): Promise<OpenMeteoResponse | null> {
	const params = new URLSearchParams({
		latitude: String(coords.lat),
		longitude: String(coords.lon),
		current:
			"temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m",
		hourly: "temperature_2m,precipitation_probability,weather_code",
		daily:
			"weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset",
		temperature_unit: "fahrenheit",
		wind_speed_unit: "mph",
		precipitation_unit: "inch",
		timezone: "auto",
		forecast_days: "7",
	});
	try {
		const res = await fetch(
			`https://api.open-meteo.com/v1/forecast?${params.toString()}`,
			{ signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) },
		);
		if (!res.ok) {
			console.error("Open-Meteo fetch failed", res.status);
			return null;
		}
		return (await res.json()) as OpenMeteoResponse;
	} catch (e) {
		console.error("Open-Meteo fetch failed", e);
		return null;
	}
}

/** Fetch the weather for a query. Coordinates win (they come from the
 * device); a bare label is geocoded; with neither, the Kokomo default
 * is used and the card says so. Returns null on any failure — the
 * caller falls back to the normal search instead of showing an error. */
export async function getWeather(
	query: string,
	locationLabel: string | null,
	coords: WeatherCoords | null,
): Promise<WeatherResult | null> {
	let resolved = validCoords(coords);
	let label = (locationLabel ?? "").trim() || null;
	if (!resolved && label) {
		resolved = await geocodeLabel(label);
	}
	if (!resolved) {
		resolved = {
			lat: DEFAULT_LOCATION.latitude,
			lon: DEFAULT_LOCATION.longitude,
		};
		label = DEFAULT_LOCATION.label;
	}

	// Rounded to ~100 m so GPS jitter on the same spot hits the cache.
	const cacheKey = `os:weather:${resolved.lat.toFixed(3)},${resolved.lon.toFixed(3)}`;
	const cached = await cacheGet<WeatherResult>(cacheKey);
	if (cached) return { ...cached, query };

	const data = await fetchOpenMeteo(resolved);
	const cur = data?.current;
	if (
		!data ||
		!cur ||
		typeof cur.temperature_2m !== "number" ||
		typeof cur.weather_code !== "number"
	) {
		return null;
	}

	// Hourly: the array starts at 00:00 local today; take the 12 hours
	// from the current hour onward.
	const hourlyTimes = data.hourly?.time ?? [];
	const currentHour = (cur.time ?? "").slice(0, 13);
	let startIdx = hourlyTimes.findIndex((t) => t.slice(0, 13) === currentHour);
	if (startIdx < 0) {
		startIdx = hourlyTimes.findIndex((t) => t >= (cur.time ?? ""));
	}
	if (startIdx < 0) startIdx = 0;
	const hourly: WeatherHour[] = [];
	for (let i = startIdx; i < Math.min(hourlyTimes.length, startIdx + 12); i++) {
		const code = data.hourly?.weather_code?.[i] ?? 0;
		hourly.push({
			time: hourlyTimes[i],
			temperature: data.hourly?.temperature_2m?.[i] ?? 0,
			weatherCode: code,
			condition: weatherCondition(code),
			precipitationProbability:
				data.hourly?.precipitation_probability?.[i] ?? null,
		});
	}

	const daily: WeatherDay[] = [];
	const dailyTimes = data.daily?.time ?? [];
	for (let i = 0; i < dailyTimes.length; i++) {
		const code = data.daily?.weather_code?.[i] ?? 0;
		daily.push({
			date: dailyTimes[i],
			weatherCode: code,
			condition: weatherCondition(code),
			tempMax: data.daily?.temperature_2m_max?.[i] ?? 0,
			tempMin: data.daily?.temperature_2m_min?.[i] ?? 0,
			precipitationProbabilityMax:
				data.daily?.precipitation_probability_max?.[i] ?? null,
		});
	}

	const result: WeatherResult = {
		query,
		location: {
			label: label ?? DEFAULT_LOCATION.label,
			latitude: resolved.lat,
			longitude: resolved.lon,
		},
		current: {
			time: cur.time ?? "",
			temperature: cur.temperature_2m,
			feelsLike: cur.apparent_temperature ?? cur.temperature_2m,
			humidity: cur.relative_humidity_2m ?? 0,
			windSpeed: cur.wind_speed_10m ?? 0,
			windDirection: cur.wind_direction_10m ?? 0,
			windGusts: cur.wind_gusts_10m ?? null,
			precipitation: cur.precipitation ?? 0,
			weatherCode: cur.weather_code,
			condition: weatherCondition(cur.weather_code),
			isDay: cur.is_day === 1,
			cloudCover: cur.cloud_cover ?? 0,
		},
		hourly,
		daily,
		sunrise: data.daily?.sunrise?.[0] ?? null,
		sunset: data.daily?.sunset?.[0] ?? null,
		fetchedAt: Date.now(),
	};
	await cacheSet(cacheKey, result, WEATHER_TTL_SECONDS);
	return result;
}
