// Air-quality intent detection (Justin's 2026-12-04 request, intent
// router part 3): pure pattern matching, no model call, no network —
// so an air-quality question routes to Open-Meteo instantly and a
// non-air-quality question never does. This file has no imports on
// purpose: the patterns are testable in isolation (see
// air-quality-intent.test.ts, run before every publish that touches
// them).
//
// A query routes to air quality only when it names the air itself
// ("air quality", "aqi", "smog", "pm2.5") or air pollution in
// general. "Air" alone never routes ("air conditioner", "air fryer"),
// and other kinds of pollution ("noise", "light", "water") are
// excluded, as are air-quality products ("monitor", "sensor") — those
// are shopping questions, not a request for the current reading.

// Words and phrases that mean air quality. Bare "air" is never
// enough — it has to be "air quality", "aqi", "smog", a particulate
// ("pm2.5", "pm10"), or pollution that isn't another kind.
const AIR_QUALITY_PATTERNS: RegExp[] = [
	/\bair quality\b/i,
	/\baqi\b/i,
	/\bair pollution\b/i,
	/\bsmog\b/i,
	/\bpm2\.?5\b/i,
	/\bpm10\b/i,
	/\bhow bad is the air\b/i,
	/\bis the air (bad|okay|ok|good|healthy|unhealthy|safe)\b/i,
	/\bis it safe to breathe\b/i,
	/\bair quality index\b/i,
	// Bare "pollution" on its own is almost always air ("pollution
	// in Kokomo"); the exclusions below keep the other kinds out.
	/\bpollution\b/i,
];

// This only LOOKS like air quality: another kind of pollution, or
// an air-quality product (a shopping question, not a reading).
const AIR_QUALITY_EXCLUSIONS: RegExp[] = [
	/\b(noise|light|water|soil) pollution\b/i,
	/\b(monitor|sensor|meter|purifier|detector)\b/i,
	/\bair (conditioner|conditioning|fryer|filter|mattress)\b/i,
];

/** True when the query is an air-quality question and should route
 * to the Open-Meteo air-quality card instead of the normal Tavily +
 * Gemini search. False for everything else, including questions
 * that merely contain the word "air" ("air conditioner") or another
 * kind of pollution ("noise pollution"). */
export function isAirQualityQuery(query: string): boolean {
	const q = (query ?? "").trim();
	if (!q) return false;
	if (AIR_QUALITY_EXCLUSIONS.some((re) => re.test(q))) return false;
	return AIR_QUALITY_PATTERNS.some((re) => re.test(q));
}
