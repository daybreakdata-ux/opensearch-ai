// Where the user is searching from, e.g. "Kokomo, Indiana, United States".
// Only the user's own choice is ever used: an explicit override (set by
// the user in the app menu — a device-detected spot or a typed place).
// There is NO provider/IP geolocation fallback (Justin's 2026-12-01
// request: detection always uses the device location, never the
// provider). Returns null when nothing is set; callers degrade to
// location-free behaviour instead of failing.

export async function resolveLocation(
	override?: string | null,
): Promise<string | null> {
	const clean = (override ?? "").trim();
	if (clean) return clean;
	return null;
}
