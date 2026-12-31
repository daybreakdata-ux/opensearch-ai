// People/contact lookup intent (Justin's 2026-12-26 request): pure
// pattern matching, no model call, no network. Detects "what is
// <name> of <place>'s phone number" style questions and extracts the
// person and place so lib/people.ts can deep-search public
// people-search/directory sources instead of deflecting.

export interface PeopleQuery {
	name: string;
	place: string | null;
	kind: "phone" | "contact" | "address";
	// Everything the question asked for — "phone number and address"
	// must be answered in both halves, never just one.
	wantsPhone: boolean;
	wantsAddress: boolean;
}

const US_STATES =
	"alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming";

const titleCase = (s: string) =>
	s
		.trim()
		.replace(/\s+/g, " ")
		.split(" ")
		.map((w) =>
			w.length <= 2 && /^[a-z]{2}$/i.test(w)
				? w.toUpperCase()
				: w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(),
		)
		.join(" ");

// "greentown Indianas" -> "Greentown Indiana": a trailing possessive
// s glued to a state name is punctuation, not part of the place.
const cleanPlace = (raw: string): string | null => {
	let p = raw
		.trim()
		.replace(/[?.!,]+$/g, "")
		.replace(/['’]s$/i, "")
		.trim();
	p = p.replace(new RegExp(`\\b(${US_STATES})s$`, "i"), "$1");
	p = p.replace(/\s+(phone|number|contact|address|info).*$/i, "").trim();
	if (!p || p.split(/\s+/).length > 5) return null;
	return titleCase(p);
};

const cleanName = (raw: string): string | null => {
	const n = raw
		.trim()
		.replace(/[?.!,]+$/g, "")
		.replace(/['’]s$/i, "")
		.replace(/^(the|a|an)\s+/i, "")
		.trim();
	const words = n.split(/\s+/).filter(Boolean);
	if (words.length < 2 || words.length > 4) return null;
	if (!words.every((w) => /^[a-z][a-z.'-]*$/i.test(w))) return null;
	if (
		/\b(how|what|when|where|why|who|much|many|is|are|the|a|an)\b/i.test(
			words[0],
		)
	)
		return null;
	// Businesses belong to the store card, not people lookup.
	if (
		/\b(walmart|target|amazon|store|shop|restaurant|pizza|bank|hospital|school|church|hotel|motel|pharmacy|clinic|office|company|inc|llc|university|college|department|county|city|township|services|solutions|group|team)\b/i.test(
			n,
		)
	)
		return null;
	return titleCase(n);
};

const STATE_ABBREVS =
	"AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC";

// How many trailing words of `words` form a state name/abbrev, or 0.
// Abbreviations must be uppercase in the original ("Kokomo IN") so a
// lowercase "in" preposition is never mistaken for Indiana.
const stateWordCount = (words: string[]): number => {
	const last = words[words.length - 1] ?? "";
	const lastTwo = words.slice(-2).join(" ").toLowerCase();
	if (
		/^(new hampshire|new jersey|new mexico|new york|north carolina|north dakota|rhode island|south carolina|south dakota|west virginia)$/.test(
			lastTwo,
		)
	)
		return 2;
	if (new RegExp(`^(${US_STATES})$`, "i").test(last)) return 1;
	if (new RegExp(`^(${STATE_ABBREVS})$`).test(last)) return 1;
	return 0;
};

// Bare "Bridget Marshall Kokomo Indiana" (Justin, 2026-12-31): a
// person name + place with no phone/address keyword is still a
// people lookup — answer both halves. The whole query must be just
// name + city + state (optionally "name in/of/from city state"), so
// general questions, topics, and businesses never route here. A
// bare name with no place does not route.
const parseBareNamePlace = (q: string): PeopleQuery | null => {
	const stripped = q
		.replace(/^(?:find|look up|search for)\s+/i, "")
		.replace(/,/g, " ")
		.replace(/[?.!]+$/g, "")
		.replace(/\s+/g, " ")
		.trim();
	if (/\d/.test(stripped)) return null;
	if (
		/\b(how|what|when|where|why|who|is|are|do|does|can|best|top|near|reviews?|menu|hours|open|weather|price|buy|cheap|jobs?|hiring|news|obituary|arrest|mugshot)\b/i.test(
			stripped,
		)
	)
		return null;

	const both = {
		kind: "contact" as const,
		wantsPhone: true,
		wantsAddress: true,
	};

	// "bridget marshall in kokomo indiana"
	const prep = stripped.match(/^(.+?)\s+(?:in|of|from)\s+(.+)$/i);
	if (prep) {
		const placeWords = prep[2].split(/\s+/);
		if (stateWordCount(placeWords) > 0) {
			const name = cleanName(prep[1]);
			const place = cleanPlace(prep[2]);
			if (name && place) return { name, place, ...both };
		}
		return null;
	}

	const words = stripped.split(/\s+/);
	const stateWords = stateWordCount(words);
	if (!stateWords) return null;
	const beforeState = words.slice(0, words.length - stateWords);

	// Every split into name (2-4 words) + city (1-3 words); score and
	// take the best so "Daniel Brown Jr Kokomo Indiana" and
	// "Mary Ann Smith Fort Wayne Indiana" split correctly.
	let best: { name: string; place: string; score: number } | null = null;
	for (let nameLen = 2; nameLen <= 4; nameLen++) {
		const cityWords = beforeState.slice(nameLen);
		if (cityWords.length < 1 || cityWords.length > 3) continue;
		if (
			cityWords.some((w) =>
				/^(jr|sr|ii|iii|iv|md|esq)\.?$/i.test(w),
			)
		)
			continue;
		const name = cleanName(beforeState.slice(0, nameLen).join(" "));
		const place = cleanPlace(words.slice(nameLen).join(" "));
		if (!name || !place) continue;
		let score =
			(nameLen === 2 ? 3 : nameLen === 3 ? 2 : 1) +
			(cityWords.length === 1 ? 2 : cityWords.length === 2 ? 1 : 0);
		if (/\b(jr|sr|ii|iii|iv)\.?$/i.test(name)) score += 3;
		// "Fort Wayne", "New Albany", "St Louis" are cities, not names.
		if (
			/^(fort|new|saint|st|port|lake|mount|mt|san|santa|las|los|el|grand)$/i.test(
				cityWords[0],
			)
		)
			score += 3;
		if (/^[a-z]\.?$/i.test(beforeState[1] ?? "")) score += 2;
		if (!best || score >= best.score) best = { name, place, score };
	}
	return best ? { name: best.name, place: best.place, ...both } : null;
};

const KIND_RE =
	/\b(phone|cell|telephone|contact|address|number)\b/i;

export function parsePeopleQuery(query: string): PeopleQuery | null {
	const q = (query ?? "").trim().replace(/\s+/g, " ");
	if (!q) return null;
	// Weather/store/shopping phrasing never routes here.
	if (/\b(hours|open|near me|directions|weather|price|buy)\b/i.test(q))
		return null;
	// No phone/address keyword: only a bare name + place routes.
	if (!KIND_RE.test(q)) return parseBareNamePlace(q);

	const wantsAddress = /\baddress\b/i.test(q);
	const wantsPhone =
		/\b(phone|cell|telephone|number)\b/i.test(q) || !wantsAddress;
	const kind: PeopleQuery["kind"] =
		wantsAddress && !/\b(phone|cell|telephone|number)\b/i.test(q)
			? "address"
			: /\bcontact\b/i.test(q) && !/\bphone|number\b/i.test(q)
				? "contact"
				: "phone";

	let m: RegExpMatchArray | null;

	// "what is earl royce of greentown Indianas phone number"
	// "earl royce in greentown indiana phone number"
	m = q.match(
		/^(?:what(?:'s| is)|find|get|look up|search for)?\s*(.+?)\s+(?:of|in|from)\s+(.+?)(?:['’]s|s)?\s+(?:phone|cell|telephone|contact|address)\b/i,
	);
	if (m) {
		const name = cleanName(m[1]);
		const place = cleanPlace(m[2]);
		if (name) return { name, place, kind, wantsPhone, wantsAddress };
	}

	// "phone number for/of earl royce in greentown indiana"
	m = q.match(
		/\b(?:phone|cell|telephone|contact|address)(?:\s+(?:number|info|information|details))?\s+(?:for|of)\s+(.+?)(?:\s+(?:in|of|from)\s+(.+?))?[?.!]*$/i,
	);
	if (m) {
		const name = cleanName(m[1]);
		const place = m[2] ? cleanPlace(m[2]) : null;
		if (name) return { name, place, kind, wantsPhone, wantsAddress };
	}

	// "earl royce's phone number" / "earl royce phone number greentown"
	m = q.match(
		/^(?:what(?:'s| is)|find|get|look up)?\s*(.+?)(?:['’]s)?\s+(?:phone|cell|telephone|contact|address)\b\s*(?:number|info|information|details)?\s*(?:in\s+(.+?))?[?.!]*$/i,
	);
	if (m) {
		const name = cleanName(m[1]);
		const place = m[2] ? cleanPlace(m[2]) : null;
		if (name) return { name, place, kind, wantsPhone, wantsAddress };
	}

	return null;
}
