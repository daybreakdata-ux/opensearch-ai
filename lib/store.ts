// Store card data, extracted from the Tavily search results we
// already have (Justin's 2026-12-04 request: "a card cannot be built
// based off search results that we already have?" — yes, it can).
// No Google Places API, no billing, no extra cost — the card is
// built from the result titles + snippets + URLs that Tavily already
// returns for the query. Best-effort: only fields we can pull
// confidently are shown; anything missing is left out, never
// guessed. If a search doesn't yield enough to build a useful card
// (no address, or no phone/hours to go with it), extraction returns
// null and the route falls back to the normal AI answer.
//
// The StoreResult shape is deliberately the same one a Google Places
// lookup would return (name, rating, hours, address, phone, website,
// photos) — when Justin gets Places set up later, the route can feed
// this same card from Places instead, and the card component
// (app/StoreCard.tsx) doesn't change.
import type { Result } from "@/app/types";

export interface StoreResult {
	query: string;
	/** Display name, e.g. "Meijer". */
	name: string;
	/** Category when a snippet states one, e.g. "Supermarket". */
	category?: string;
	/** "4.3" — only when a snippet states a rating. */
	rating?: string;
	/** "3.9K" — review count as written, only with a rating. */
	reviewCount?: string;
	/** Short hours line, e.g. "Open · Closes 12 AM". Best-effort. */
	hours?: string;
	/** Street address, e.g. "2301 E Markland Ave, Kokomo, IN 46901". */
	address?: string;
	/** "(765) 454-7800" — digits + formatting for the tel: link. */
	phone?: string;
	/** The business's own site, when a result links to it. */
	website?: string;
	/** Google Maps directions link, built from the address. */
	directionsUrl?: string;
	/** First Tavily image for the query, when one exists. */
	image?: string;
	/** Where the fields came from — "search" now, "places" later. */
	source: "search" | "places";
	fetchedAt: number;
}

// Words that signal a store question rather than part of the store's
// name — stripped to get the business name ("Meijer hours" -> "Meijer").
const STORE_INTENT_WORDS =
	/\b(hours?|open|closed|close|closes|closing|near\s+me|directions?|phone|call|address|location|menu|order|delivery|pickup)\b/gi;

// A question word or a "best/top/cheapest" word means the user wants
// a list or an answer, not one store's card ("best pizza in Kokomo",
// "what time does Meijer close" is a question — though "Meijer hours"
// is a card). Questions still get the AI answer.
const NOT_A_STORE_RE =
	/^(what|how|why|when|who|where|which|is|are|does|do|can|should)\b/i;
const LIST_WORDS_RE = /\b(best|top|cheapest|cheaper|highest|rated|nearby|around)\b/i;

// A US street address with city, state and ZIP, e.g.
// "2301 E Markland Ave, Kokomo, IN 46901".
const ADDRESS_RE =
	/\b\d{1,6}\s+(?:[NSEW]\s+)?[A-Za-z0-9.'-]+(?:\s+[A-Za-z0-9.'-]+)*?\s+(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Ln|Lane|Ct|Court|Way|Hwy|Highway|Pkwy|Parkway)\b[^,]*,\s*[A-Za-z][A-Za-z\s]+,\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/;

// A US phone number, e.g. "(765) 454-7800", "765-454-7800".
const PHONE_RE = /\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/;

// Hours, in the forms snippets actually use. Tried in order; the
// first match wins.
const HOURS_PATTERNS: RegExp[] = [
	// "Open · Closes 12 AM" / "Open, closes 10 PM"
	/Open\s*(?:now\s*)?[·•,-]?\s*closes?\s+(\d{1,2}(?::\d{2})?\s*(?:AM|PM|am|pm))/i,
	// "Closes 12 AM"
	/closes?\s+(\d{1,2}(?::\d{2})?\s*(?:AM|PM|am|pm))/i,
	// "Open 24 hours"
	/Open\s+24\s+hours?/i,
	// "Hours: 6 AM - 12 AM" / "Hours: Mon-Sun 6am-12am"
	/Hours?:\s*([^.;\n]{3,80})/i,
];

// Rating, in the forms snippets use: "4.3 ★ (3.9K)", "4.3 stars",
// "Rated 4.3 out of 5".
const RATING_PATTERNS: RegExp[] = [
	/(\d\.\d)\s*★\s*\(([^)]+)\)/,
	/(\d\.\d)\s*stars?/,
	/[Rr]ated?\s+(\d\.\d)\s*(?:out of 5)?/,
];

// Aggregator / map pages are not the business's website — skip them
// when picking the website link.
const AGGREGATOR_HOST_RE =
	/(google\.com|maps\.google|yelp\.|tripadvisor\.|facebook\.com|instagram\.com|wikipedia\.org|mapquest\.|bing\.com)/i;

function cleanBusinessName(query: string): string {
	return query
		.replace(STORE_INTENT_WORDS, " ")
		.replace(/\s+/g, " ")
		.trim();
}

function formatPhone(raw: string): string {
	const digits = raw.replace(/\D/g, "");
	if (digits.length === 10) {
		return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
	}
	if (digits.length === 11 && digits.startsWith("1")) {
		return `(${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
	}
	return raw.trim();
}

function extractHours(text: string): string | undefined {
	for (const re of HOURS_PATTERNS) {
		const m = re.exec(text);
		if (!m) continue;
		// "Open 24 hours" has no capture group — return the match.
		if (re === HOURS_PATTERNS[2]) return "Open 24 hours";
		if (re === HOURS_PATTERNS[0] || re === HOURS_PATTERNS[1]) {
			const time = (m[1] ?? "").trim().toUpperCase();
			return time ? `Open · Closes ${time}` : undefined;
		}
		const hours = (m[1] ?? "").trim();
		if (hours) return hours;
	}
	return undefined;
}

function extractRating(text: string): { rating?: string; reviewCount?: string } {
	for (const re of RATING_PATTERNS) {
		const m = re.exec(text);
		if (!m) continue;
		const rating = m[1];
		// "4.3 ★ (3.9K)" carries the review count in group 2.
		const reviewCount = re === RATING_PATTERNS[0] ? (m[2] ?? "").trim() : undefined;
		if (rating) return { rating, reviewCount: reviewCount || undefined };
	}
	return {};
}

/** Try to build a store card from Tavily results. Returns null when
 * there isn't enough to show a useful card — the caller falls back
 * to the normal AI answer. The bar is deliberately high: an address
 * AND (a phone number OR hours), from results that name the same
 * business the user asked about. A bare address or a bare phone
 * number on its own is not a store card. */
export function extractStore(
	query: string,
	results: Result[],
	locationLabel?: string | null,
): StoreResult | null {
	const trimmed = (query ?? "").trim();
	if (!trimmed) return null;
	if (NOT_A_STORE_RE.test(trimmed)) return null;
	if (LIST_WORDS_RE.test(trimmed)) return null;

	const businessName = cleanBusinessName(trimmed);
	if (!businessName) return null;
	// A store name is short. A long query is a question or a
	// description, not a store.
	if (businessName.split(/\s+/).length > 4) return null;

	const nameLower = businessName.toLowerCase();
	// Candidate results: the ones that name the business. The query
	// words must appear in the title (or the title in the query) so a
	// category search ("plumbers near me") doesn't become one
	// plumber's card.
	const candidates = (results ?? []).filter((r) => {
		const title = (r.title ?? "").toLowerCase();
		const url = (r.url ?? "").toLowerCase();
		if (!title && !url) return false;
		return title.includes(nameLower) || nameLower.includes(title.replace(/[^a-z0-9 ]/g, "").trim()) || url.includes(nameLower.replace(/\s+/g, ""));
	});
	if (candidates.length === 0) return null;

	// Search the candidate titles + snippets for the fields.
	const haystack = candidates
		.map((r) => `${r.title ?? ""}\n${r.description ?? ""}`)
		.join("\n");

	const addressMatch = ADDRESS_RE.exec(haystack);
	const address = addressMatch ? addressMatch[0].replace(/\s+/g, " ").trim() : undefined;
	const phoneMatch = PHONE_RE.exec(haystack);
	const phone = phoneMatch ? formatPhone(phoneMatch[0]) : undefined;
	const hours = extractHours(haystack);
	const { rating, reviewCount } = extractRating(haystack);

	// The bar: an address AND (a phone number OR hours). Without an
	// address there is no local store to show; without a phone or
	// hours the card is just a name.
	if (!address || (!phone && !hours)) return null;

	// Website: the first candidate result that is the business's own
	// site, not an aggregator or a map page.
	let website: string | undefined;
	for (const r of candidates) {
		const url = r.url ?? "";
		if (!url) continue;
		let host = "";
		try {
			host = new URL(url).hostname.toLowerCase();
		} catch {
			continue;
		}
		if (AGGREGATOR_HOST_RE.test(host)) continue;
		website = url;
		break;
	}

	// Category: a snippet that calls it a type of store ("Supermarket",
	// "Grocery store", "Pharmacy"). Best-effort, first match wins.
	const categoryMatch =
		/\b(Supermarket|Grocery store|Grocery|Pharmacy|Department store|Hardware store|Restaurant|Coffee shop|Bakery|Gas station|Convenience store|Clothing store|Electronics store|Furniture store|Auto parts store|Bank|Hotel)\b/i.exec(
			haystack,
		);
	const category = categoryMatch ? categoryMatch[1] : undefined;

	// Name: the business name as the user typed it, tidied.
	const name = businessName
		.split(/\s+/)
		.map((w) => w.charAt(0).toUpperCase() + w.slice(1))
		.join(" ");

	const directionsUrl = address
		? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`
		: undefined;

	// First image for the query (Tavily hands out query-level images).
	const image = candidates.find((r) => r.thumbnail?.src)?.thumbnail?.src;

	return {
		query: trimmed,
		name,
		category,
		rating,
		reviewCount,
		hours,
		address,
		phone,
		website,
		directionsUrl,
		image,
		source: "search",
		fetchedAt: Date.now(),
	};
}
