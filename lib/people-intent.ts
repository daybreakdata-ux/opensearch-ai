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
		/\b(walmart|target|amazon|store|shop|restaurant|pizza|bank|hospital|school|church|hotel|motel|pharmacy|clinic|office|company|inc|llc)\b/i.test(
			n,
		)
	)
		return null;
	return titleCase(n);
};

const KIND_RE =
	/\b(phone|cell|telephone|contact|address|number)\b/i;

export function parsePeopleQuery(query: string): PeopleQuery | null {
	const q = (query ?? "").trim().replace(/\s+/g, " ");
	if (!q || !KIND_RE.test(q)) return null;
	// Weather/store/shopping phrasing never routes here.
	if (/\b(hours|open|near me|directions|weather|price|buy)\b/i.test(q))
		return null;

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
