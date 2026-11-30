// GET /api/location/reverse?lat=<lat>&lon=<lon>
// Turns device coordinates (from the browser geolocation prompt, which the
// user explicitly opts into) into a "City, State, Country" label, via
// OpenStreetMap Nominatim — free, no key. Only used when the user taps
// Auto in the precise-location menu; the approximate (IP/manual) location
// never touches this route.
import { NextResponse } from "next/server";

export async function GET(req: Request) {
	const { searchParams } = new URL(req.url);
	const lat = searchParams.get("lat");
	const lon = searchParams.get("lon");
	const latNum = lat === null ? NaN : Number(lat);
	const lonNum = lon === null ? NaN : Number(lon);
	if (
		Number.isNaN(latNum) ||
		Number.isNaN(lonNum) ||
		latNum < -90 ||
		latNum > 90 ||
		lonNum < -180 ||
		lonNum > 180
	) {
		return NextResponse.json(
			{ error: "lat and lon are required" },
			{ status: 400 },
		);
	}

	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), 10000);
	try {
		const res = await fetch(
			`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latNum}&lon=${lonNum}&zoom=10`,
			{
				headers: {
					// Nominatim's usage policy requires a real User-Agent.
					"User-Agent": "OpenSearch (https://opensearch-ai.vercel.app)",
					Accept: "application/json",
				},
				signal: controller.signal,
			},
		);
		if (!res.ok) {
			return NextResponse.json({ error: "Lookup failed" }, { status: 502 });
		}
		const data = (await res.json()) as {
			address?: Record<string, string>;
			display_name?: string;
		};
		const a = data.address ?? {};
		const city =
			a.city ?? a.town ?? a.village ?? a.municipality ?? a.county ?? "";
		const label =
			[city, a.state ?? "", a.country ?? ""].filter(Boolean).join(", ") ||
			data.display_name?.split(",").slice(0, 3).join(", ").trim() ||
			"Unknown location";
		return NextResponse.json({ location: label });
	} catch {
		return NextResponse.json({ error: "Lookup failed" }, { status: 502 });
	} finally {
		clearTimeout(timeout);
	}
}
