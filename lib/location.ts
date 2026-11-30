import { headers } from "next/headers";

// Where the user is searching from, e.g. "Kokomo, Indiana, United States".
// Prefers an explicit override (set by the user in the app menu), then
// Vercel's IP geolocation headers (city-level, no permission prompt).
// Returns null when nothing is known; callers degrade to location-free
// behaviour instead of failing.

export async function resolveLocation(
	override?: string | null,
): Promise<string | null> {
	const clean = (override ?? "").trim();
	if (clean) return clean;
	try {
		const h = await headers();
		const city = decodeHeader(h.get("x-vercel-ip-city"));
		const region = decodeHeader(h.get("x-vercel-ip-country-region"));
		const country = decodeHeader(h.get("x-vercel-ip-country"));
		const parts = [city, region, country].filter(Boolean);
		return parts.length > 0 ? parts.join(", ") : null;
	} catch {
		return null;
	}
}

function decodeHeader(value: string | null): string | null {
	if (!value) return null;
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
}
