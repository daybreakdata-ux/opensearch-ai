// Air-quality data for the intent router (Justin's 2026-12-04 request,
// part 3): Open-Meteo Air Quality API, free with no API key and no
// account — 10,000 calls/day, 5,000/hour, 600/min, non-commercial
// (verified live 2026-12-04 for Kokomo). Current US AQI + PM2.5 /
// PM10 / ozone / NO2 / SO2 / CO / dust, plus the next 12 hourly AQI
// values for the strip. Cache 60 min (hourly data); failures are
// never cached and the caller falls back to the normal Tavily +
// Gemini search.
//
// Honest caveat, stated on the card: for the US the data comes from
// the CAMS global model (~45 km, 3-hourly), not a ground station in
// the user's town — the values are modelled forecasts, not sensor
// readings.
//
// This is structured data for the air-quality card, NOT a cited
// search source — the same distinction as the weather card
// (Open-Meteo) and the currency card (Frankfurter). The route
// bypasses Tavily entirely, so no API ever appears as a source.
import { cacheGet, cacheSet } from "./kv-cache";
import { geocodeLabel, validCoords, type WeatherCoords } from "./weather";

export interface AirQualityHour {
	/** Local ISO hour, e.g. "2026-12-04T15:00" (location timezone). */
	time: string;
	usAqi: number;
}

export interface AirQualityResult {
	query: string;
	location: { label: string; latitude: number; longitude: number };
	current: {
		time: string;
		usAqi: number;
		pm25: number | null;
		pm10: number | null;
		ozone: number | null;
		nitrogenDioxide: number | null;
		sulphurDioxide: number | null;
		carbonMonoxide: number | null;
		dust: number | null;
	};
	/** The next 12 hourly US AQI values from the current hour onward. */
	hourly: AirQualityHour[];
	fetchedAt: number;
}

const AQ_TTL_SECONDS = 3600; // 60 minutes — hourly data
const FETCH_TIMEOUT_MS = 10000;

// No location at all (never set one, GPS denied, geocode failed):
// fall back to Kokomo — the app's user lives there — and say so in
// the card, so the air quality is never silently for somewhere else.
const DEFAULT_LOCATION = {
	label: "Kokomo, Indiana, United States",
	latitude: 40.4864,
	longitude: -86.1336,
};

// US EPA AQI bands. The colour is the dot/bar colour on the card.
export function aqiCategory(aqi: number): { label: string; color: string } {
	if (aqi <= 50) return { label: "Good", color: "#22c55e" };
	if (aqi <= 100) return { label: "Moderate", color: "#eab308" };
	if (aqi <= 150) return { label: "Unhealthy for Sensitive Groups", color: "#f97316" };
	if (aqi <= 200) return { label: "Unhealthy", color: "#ef4444" };
	if (aqi <= 300) return { label: "Very Unhealthy", color: "#a855f7" };
	return { label: "Hazardous", color: "#7f1d1d" };
}

interface OpenMeteoAirQualityResponse {
	current?: {
		time?: string;
		us_aqi?: number;
		pm2_5?: number;
		pm10?: number;
		ozone?: number;
		nitrogen_dioxide?: number;
		sulphur_dioxide?: number;
		carbon_monoxide?: number;
		dust?: number;
	};
	hourly?: {
		time?: string[];
		us_aqi?: (number | null)[];
	};
}

async function fetchAirQuality(
	coords: WeatherCoords,
): Promise<OpenMeteoAirQualityResponse | null> {
	const params = new URLSearchParams({
		latitude: String(coords.lat),
		longitude: String(coords.lon),
		current:
			"us_aqi,pm2_5,pm10,ozone,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide,dust",
		hourly: "us_aqi",
		forecast_days: "1",
		timezone: "auto",
	});
	try {
		const res = await fetch(
			`https://air-quality-api.open-meteo.com/v1/air-quality?${params.toString()}`,
			{ signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) },
		);
		if (!res.ok) {
			console.error("Open-Meteo air-quality fetch failed", res.status);
			return null;
		}
		return (await res.json()) as OpenMeteoAirQualityResponse;
	} catch (e) {
		console.error("Open-Meteo air-quality fetch failed", e);
		return null;
	}
}

/** Fetch air quality for resolved coordinates. Cached 60 min, keyed
 * by rounded coordinates so GPS jitter doesn't bust it. Returns null
 * on any failure — the caller falls back instead of showing an error.
 * The label is what the card shows; pass the resolved location label
 * (or the Kokomo default). */
export async function getAirQualityByCoords(
	coords: WeatherCoords,
	label: string,
	query = "",
): Promise<AirQualityResult | null> {
	// Rounded to ~100 m so GPS jitter on the same spot hits the cache.
	const cacheKey = `os:airquality:${coords.lat.toFixed(3)},${coords.lon.toFixed(3)}`;
	const cached = await cacheGet<AirQualityResult>(cacheKey);
	if (cached) return { ...cached, query };

	const data = await fetchAirQuality(coords);
	const cur = data?.current;
	if (!data || !cur || typeof cur.us_aqi !== "number") {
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
	const hourly: AirQualityHour[] = [];
	for (let i = startIdx; i < Math.min(hourlyTimes.length, startIdx + 12); i++) {
		hourly.push({
			time: hourlyTimes[i],
			usAqi: data.hourly?.us_aqi?.[i] ?? 0,
		});
	}

	const result: AirQualityResult = {
		query,
		location: { label, latitude: coords.lat, longitude: coords.lon },
		current: {
			time: cur.time ?? "",
			usAqi: cur.us_aqi,
			pm25: cur.pm2_5 ?? null,
			pm10: cur.pm10 ?? null,
			ozone: cur.ozone ?? null,
			nitrogenDioxide: cur.nitrogen_dioxide ?? null,
			sulphurDioxide: cur.sulphur_dioxide ?? null,
			carbonMonoxide: cur.carbon_monoxide ?? null,
			dust: cur.dust ?? null,
		},
		hourly,
		fetchedAt: Date.now(),
	};
	await cacheSet(cacheKey, result, AQ_TTL_SECONDS);
	return result;
}

/** Fetch the air quality for a query. Coordinates win (they come
 * from the device); a bare label is geocoded; with neither, the
 * Kokomo default is used and the card says so. Returns null on any
 * failure — the caller falls back to the normal search instead of
 * showing an error. */
export async function getAirQuality(
	query: string,
	locationLabel: string | null,
	coords: WeatherCoords | null,
): Promise<AirQualityResult | null> {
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
	return getAirQualityByCoords(
		resolved,
		label ?? DEFAULT_LOCATION.label,
		query,
	);
}
