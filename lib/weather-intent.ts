// Weather intent detection (Justin's 2026-12-03 request, intent router
// part 1): pure pattern matching, no model call, no network — so a
// weather question routes to Open-Meteo instantly and a non-weather
// question never does. This file has no imports on purpose: the
// patterns are testable in isolation (see weather-intent.test.ts, run
// before every publish that touches them).
//
// Two lists: patterns that mean "weather", and exclusions that mean
// "this only LOOKS like weather" (a product, a song, a film, a place
// that isn't Earth). A query routes to weather only when a pattern
// matches AND no exclusion matches.

// Words and phrases that mean weather. Ambiguous words (rain, snow,
// wind, storm, hail, fog) are matched only in weather phrases, never
// bare — "snow blower" and "wind turbine" are not weather questions.
const WEATHER_PATTERNS: RegExp[] = [
	/\bweather\b/i,
	/\bforecast\b/i,
	/\btemperature\b/i,
	/\bhumidity\b/i,
	/\bhumid\b/i,
	/\bprecipitation\b/i,
	/\bdrizzle\b/i,
	/\bsleet\b/i,
	/\bblizzard\b/i,
	/\bthunderstorm\b/i,
	/\bsnowing\b/i,
	/\bsnowfall\b/i,
	/\bwindy\b/i,
	/\bwind chill\b/i,
	/\bwind speed\b/i,
	/\bheat index\b/i,
	/\buv index\b/i,
	/\bdew point\b/i,
	/\bfeels like\b/i,
	/\bcold front\b/i,
	/\bheat wave\b/i,
	/\bcold snap\b/i,
	/\bovercast\b/i,
	/\bcloudy\b/i,
	/\bsunny\b/i,
	/\bfoggy\b/i,
	/\bicy\b/i,
	/\bblack ice\b/i,
	/\bfahrenheit\b/i,
	/\bcelsius\b/i,
	// "how hot / cold / warm / cool is it"
	/\bhow (hot|cold|warm|cool) is it\b/i,
	// "will it rain / snow / storm", "is it going to rain", "is it raining"
	/\bwill it (rain|snow|storm)\b/i,
	/\bis it (going to )?(rain|snow|storm|sunny|cloudy|raining|snowing)\b/i,
	/\bchance of (rain|snow|storm|precipitation)\b/i,
	// "rain / snow / storm today | tomorrow | tonight | this weekend"
	/\b(rain|snow|storm) (today|tomorrow|tonight|this weekend)\b/i,
	// "raining", "snowing"
	/\b(rain|snow)ing\b/i,
	// "what's the weather / temp / temperature / forecast"
	/\bwhat'?s the (weather|temp|temperature|forecast)\b/i,
	// "the temp outside / in Kokomo / today", "temp outside"
	/\bthe temp (outside|today|tonight|tomorrow|right now)\b/i,
	/\btemp (outside|today|tonight|tomorrow)\b/i,
	// "how many degrees outside", "90°F", "72 degrees"
	/\bdegrees?\b[^.?!]{0,30}\b(outside|today|tonight|tomorrow)\b/i,
	/\b\d+\s*°\s*[fc]\b/i,
	// "freezing rain", "is it freezing", "freezing tonight"
	/\bfreezing (rain|outside|tonight|today|tomorrow)\b/i,
	/\bis it freezing\b/i,
	// "frost tonight", "frost warning"
	/\bfrost (tonight|today|tomorrow|warning)\b/i,
	// "storm warning", "is there a storm", "storm coming"
	/\bstorm (warning|watch|coming|today|tomorrow|tonight)\b/i,
	/\bis there a storm\b/i,
	// "tornado warning", "hurricane"
	/\btornado\b/i,
	/\bhurricane\b/i,
	// "fog" — but not "fog lights" (a car part); the lookahead keeps it out.
	/\bfog\b(?!\s+lights?\b)/i,
	// "hail" — but not "hail mary" (football).
	/\bhail\b(?!\s+mary\b)/i,
	// Bare "rain" / "snow" / "storm" as a whole query or a weather
	// phrase ("rain in Kokomo"). The exclusions below keep product and
	// media uses ("rain boots", "Snow White", "Purple Rain") out.
	/\brain\b/i,
	/\bsnow\b/i,
	/\bstorm\b/i,
];

// This only LOOKS like weather: a product, a song/film/book, a brand,
// a place that isn't Earth, or an idiom. Any match here vetoes the
// weather route even when a pattern above matched.
const WEATHER_EXCLUSIONS: RegExp[] = [
	// Media and brands.
	/\b(movie|film|song|lyrics|album|book|novel|channel|app)\b/i,
	/\bstar wars\b/i,
	/\btrooper\b/i,
	/\bmarvel\b/i,
	/\bx-?men\b/i,
	// Weather gear and products.
	/\b(blower|plow|shovel|tires?|boots?|jacket|coat|sensor|gauge)\b/i,
	// Idioms and phrases that use a weather word for something else.
	/\brain check\b/i,
	/\brain dance\b/i,
	/\bsnow day\b/i,
	/\bsnow white\b/i,
	/\bhow to weather\b/i,
	/\bpurple\b/i,
	// Not Earth — the weather card is for Earth locations only.
	/\b(mars|venus|jupiter|saturn|neptune|mercury)\b/i,
	/\bweather on the moon\b/i,
];

/** True when the query is a weather question and should route to the
 * Open-Meteo weather card instead of the normal Tavily + Gemini
 * search. False for everything else, including questions that merely
 * contain a weather word ("snow blower", "Snow White"). */
export function isWeatherQuery(query: string): boolean {
	const q = (query ?? "").trim();
	if (!q) return false;
	if (WEATHER_EXCLUSIONS.some((re) => re.test(q))) return false;
	return WEATHER_PATTERNS.some((re) => re.test(q));
}
