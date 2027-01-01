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
	// Set when this is the reply to a clarification question Orion
	// asked ("which listing matches?") — the reply text itself
	// (an option number, a city, a name), used to pick the record.
	clarification?: string;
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

// Reverse phone lookup (Justin, 2026-12-31): a bare number
// ("7655134749"), a formatted number, or "who's number is
// 765-513-4749" is a lookup, not a chat question — and so is the
// follow-up "Who's phone number is it" after searching a number.
// Before this, bare digits were rejected by parseBareNamePlace and
// the follow-up extracted no name and consulted no context, so
// both fell through to generic chat and the banned "I do not have
// access to private personal data…" deflection.
export interface ReversePhoneQuery {
	digits: string; // 10 digits, no country code
	formatted: string; // (AAA) BBB-CCCC
	followUp: boolean; // number came from conversation context
	// Set when this is the reply to a clarification question Orion
	// asked about conflicting listings for this number — the reply
	// text (option number, name, or city) picks the record.
	clarification?: string;
}

export interface PriorMessage {
	role: string;
	content: string;
}

// A US number in any common format. Area code and exchange start
// 2-9 (NANP); not part of a longer digit run (order/tracking IDs).
const PHONE_IN_TEXT_RE =
	/(?<![\d+])(?:\+?1[\s.-]?)?\(?([2-9]\d{2})\)?[\s.-]?([2-9]\d{2})[\s.-]?(\d{4})(?!\d)/g;

export function extractPhoneDigits(text: string): string | null {
	for (const m of Array.from((text ?? "").matchAll(PHONE_IN_TEXT_RE))) {
		const digits = `${m[1]}${m[2]}${m[3]}`;
		if (/^(\d)\1{9}$/.test(digits)) continue;
		// 555-01xx is the fictional range; a real lookup never is.
		if (m[2] === "555" && /^01\d\d$/.test(m[3])) continue;
		return digits;
	}
	return null;
}

const formatDigits = (digits: string) =>
	`(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;

// Phrasings that ask whose number it is without repeating it.
const WHOSE_FOLLOWUP_RE =
	/^(?:who(?:'s| is| does)?\s+(?:phone\s+)?(?:number\s+)?(?:is\s+)?(?:it|this|that)\b|whose\s+(?:phone\s+)?number\s+is\s+(?:it|this|that)\b|who\s+(?:called|texted)(?:\s+me)?\b|who\s+is\s+(?:calling|texting)(?:\s+me)?\b|who\s+does\s+(?:it|this|that)(?:\s+number)?\s+belong\s+to\b|reverse\s+(?:phone\s+)?lookup\b)/i;

export function parseReversePhoneQuery(
	query: string,
	priorUserMessages: string[] = [],
): ReversePhoneQuery | null {
	const q = (query ?? "").trim().replace(/\s+/g, " ");
	if (!q) return null;

	const digits = extractPhoneDigits(q);
	if (digits) {
		// Order/tracking/confirmation numbers are not phone lookups
		// unless the question actually asks whose number it is.
		const asksWhose =
			/\b(who|whose|owner|belongs|reverse|lookup|look up|caller|called|spam|scam)\b/i.test(
				q,
			);
		if (
			/\b(order|tracking|confirmation|invoice|account|ticket|booking|reservation|zip|ssn|social security)\b/i.test(
				q,
			) &&
			!asksWhose
		)
			return null;
		// Weather/shopping/store phrasing with a stray number in it
		// keeps its own router.
		if (
			/\b(weather|forecast|hours|open now|directions|near me|price|buy)\b/i.test(
				q,
			) &&
			!asksWhose
		)
			return null;

		const withoutNumber = q
			.replace(PHONE_IN_TEXT_RE, " ")
			.replace(/[?.!,:'"()+-]/g, " ")
			.replace(/\s+/g, " ")
			.trim();
		// Bare number: nothing but the number itself.
		if (!withoutNumber)
			return { digits, formatted: formatDigits(digits), followUp: false };
		// Explicit forms: "who is 765-513-4749", "whose number is…",
		// "reverse lookup…", "who called from…", "is … spam".
		if (
			asksWhose ||
			/\b(phone|number|cell|telephone|contact)\b/i.test(q)
		)
			return { digits, formatted: formatDigits(digits), followUp: false };
		// A number mentioned inside some other question ("call
		// 765-513-4749 at 5") is not a lookup.
		return null;
	}

	// Follow-up with no number in it: "Who's phone number is it"
	// after the number was the previous search. Take the most
	// recent prior user message that contains a number.
	if (WHOSE_FOLLOWUP_RE.test(q.replace(/[?.!]+$/g, ""))) {
		for (let i = priorUserMessages.length - 1; i >= 0; i--) {
			const prior = priorUserMessages[i];
			if (!prior || prior.trim() === q) continue;
			const priorDigits = extractPhoneDigits(prior);
			if (priorDigits)
				return {
					digits: priorDigits,
					formatted: formatDigits(priorDigits),
					followUp: true,
				};
		}
	}
	return null;
}

// Clarification replies (Justin, 2027-01-01): when listings for a
// number conflict, Orion asks which one matches instead of dumping
// a sporadic mixed answer. The reply ("2", "Muncie", "the Kokomo
// one", "Danielle") is short and carries no number of its own, so
// it only routes when the immediately preceding assistant message
// was that clarification question — the marker phrase + the number
// are read back out of it. A fresh explicit lookup, a weather
// question, or a long unrelated message never routes here.
const REVERSE_CLARIFY_MARKER =
	/I found a few different listings for \*\*\((\d{3})\) (\d{3})-(\d{4})\*\*/;
const PEOPLE_CLARIFY_MARKER =
	/I found a few different listings for \*\*([A-Z][a-z]+(?: [A-Z][a-z.'-]+){1,3})\*\*/;

const lastAssistant = (prior: PriorMessage[]): string | null => {
	for (let i = prior.length - 1; i >= 0; i--) {
		const m = prior[i];
		if (m && m.role === "assistant" && typeof m.content === "string")
			return m.content;
	}
	return null;
};

// A clarification reply is a pick, not a new question: short, no
// question words, not a fresh search topic.
const isClarificationReply = (q: string): boolean => {
	if (!q || q.length > 80) return false;
	if (q.split(/\s+/).length > 8) return false;
	if (
		/\b(weather|forecast|hours|directions|price|buy|menu|news|recipe|how|what|when|where|why)\b/i.test(
			q,
		)
	)
		return false;
	return true;
};

export function parseReverseClarificationReply(
	query: string,
	priorMessages: PriorMessage[] = [],
): ReversePhoneQuery | null {
	const q = (query ?? "").trim().replace(/\s+/g, " ");
	if (!isClarificationReply(q)) return null;
	// A reply that itself contains a (different) number is a fresh
	// lookup, handled by parseReversePhoneQuery.
	if (extractPhoneDigits(q)) return null;
	const assistant = lastAssistant(priorMessages);
	if (!assistant) return null;
	const m = assistant.match(REVERSE_CLARIFY_MARKER);
	if (!m) return null;
	const digits = `${m[1]}${m[2]}${m[3]}`;
	return {
		digits,
		formatted: formatDigits(digits),
		followUp: true,
		clarification: q,
	};
}

export function parsePeopleClarificationReply(
	query: string,
	priorMessages: PriorMessage[] = [],
): PeopleQuery | null {
	const q = (query ?? "").trim().replace(/\s+/g, " ");
	if (!isClarificationReply(q)) return null;
	if (extractPhoneDigits(q)) return null;
	const assistant = lastAssistant(priorMessages);
	if (!assistant) return null;
	// Reverse-lookup clarification wins its own replies.
	if (REVERSE_CLARIFY_MARKER.test(assistant)) return null;
	const m = assistant.match(PEOPLE_CLARIFY_MARKER);
	if (!m) return null;
	// A city/state reply narrows the search place; an option number
	// is resolved against the re-run candidate list in people.ts.
	const isOption = /^(?:option\s*)?[1-9]$|^(?:the\s+)?(?:first|second|third|fourth)(?:\s+one)?$/i.test(
		q.replace(/[?.!]+$/g, ""),
	);
	return {
		name: m[1],
		place: isOption ? null : cleanPlace(q.replace(/^the\s+/i, "").replace(/\s+one$/i, "")),
		kind: "contact",
		wantsPhone: true,
		wantsAddress: true,
		clarification: q,
	};
}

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
