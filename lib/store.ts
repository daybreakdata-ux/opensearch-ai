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

// Today's hours (Justin's 2026-12-04 request: "Just show the hours
// for the current day", not the full weekly table). The snippets
// carry the weekly table ("Monday – Friday: 6:00 AM – 12:00 AM.
// Saturday: 6:00 AM – 12:00 AM. Sunday: ..."), so parse it and pick
// today's row, then show the status + today's closing time
// ("Open now · Closes 12 AM") — the Google-style line. The day and
// time are read in the store's timezone (America/Indiana/Indianapolis
// — Justin's stores are local), not the server's UTC clock, so "today"
// and "open now" are right in the evening.

// Day names → JS getDay() number (Sunday=0 ... Saturday=6).
const DAY_NUM: Record<string, number> = {
	sunday: 0,
	sun: 0,
	monday: 1,
	mon: 1,
	tuesday: 2,
	tue: 2,
	tues: 2,
	wednesday: 3,
	wed: 3,
	thursday: 4,
	thu: 4,
	thur: 4,
	thurs: 4,
	friday: 5,
	fri: 5,
	saturday: 6,
	sat: 6,
};

// The timezone "today" and "open now" are read in. The client sends
// its IANA timezone (from the browser, which follows the user's
// location — Justin, 2026-12-04: "read in whatever time zone the user
// is in based on location"). A missing or bad value falls back to
// Justin's home timezone instead of throwing (Intl throws on an
// unknown zone).
const DEFAULT_TZ = "America/Indiana/Indianapolis";

function resolveTimezone(tz?: string | null): string {
	if (!tz) return DEFAULT_TZ;
	try {
		new Intl.DateTimeFormat("en-US", { timeZone: tz });
		return tz;
	} catch {
		return DEFAULT_TZ;
	}
}

function timeToMinutes(t: string): number | null {
	const m = /(\d{1,2})(?::(\d{2}))?\s*(AM|PM|am|pm)/.exec(t);
	if (!m) return null;
	let h = parseInt(m[1], 10);
	const min = m[2] ? parseInt(m[2], 10) : 0;
	const ap = m[3].toUpperCase();
	if (ap === "AM") {
		if (h === 12) h = 0;
	} else if (h !== 12) {
		h += 12;
	}
	return h * 60 + min;
}

// Parse a weekly hours table into day number → {open, close}.
// Handles "Monday – Friday: 6:00 AM – 12:00 AM", "Mon-Fri: 6am-12am"
// and single days ("Saturday: 6:00 AM – 12:00 AM"). Single-day rows
// override ranges (a specific day beats a general range).
function parseWeeklyHours(haystack: string): Map<number, { open: string; close: string }> {
	const map = new Map<number, { open: string; close: string }>();
	const DAY =
		"(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun)";
	const TIME = "(\\d{1,2}(?::\\d{2})?\\s*(?:AM|PM|am|pm))";
	const rangeRe = new RegExp(
		`${DAY}\\s*[–—\\-]\\s*${DAY}\\s*:?\\s*${TIME}\\s*[–—\\-]\\s*${TIME}`,
		"gi",
	);
	let m: RegExpExecArray | null;
	while ((m = rangeRe.exec(haystack)) !== null) {
		const start = DAY_NUM[m[1].toLowerCase()];
		const end = DAY_NUM[m[2].toLowerCase()];
		const open = m[3].trim();
		const close = m[4].trim();
		if (start === undefined || end === undefined) continue;
		let d = start;
		for (let i = 0; i < 7; i++) {
			map.set(d, { open, close });
			if (d === end) break;
			d = (d + 1) % 7;
		}
	}
	const singleRe = new RegExp(`${DAY}\\s*:\\s*${TIME}\\s*[–—\\-]\\s*${TIME}`, "gi");
	while ((m = singleRe.exec(haystack)) !== null) {
		const day = DAY_NUM[m[1].toLowerCase()];
		const open = m[2].trim();
		const close = m[3].trim();
		if (day === undefined) continue;
		map.set(day, { open, close });
	}
	return map;
}

function formatTodayHours(open: string, close: string, nowMin: number): string {
	const openMin = timeToMinutes(open);
	const closeMinRaw = timeToMinutes(close);
	if (openMin === null || closeMinRaw === null) return `${open} – ${close}`;
	let closeMin = closeMinRaw;
	// A close at/after midnight ("12 AM" reads as 0) is the end of
	// the day when it is not after the open time.
	if (closeMin <= openMin) closeMin += 24 * 60;
	let isOpen = nowMin >= openMin && nowMin < closeMin;
	// Overnight range (closes after midnight): the early-morning
	// hours belong to yesterday's range.
	if (!isOpen && closeMin > 24 * 60 && nowMin < closeMin - 24 * 60) {
		isOpen = true;
	}
	if (isOpen) return `Open now · Closes ${close}`;
	return `Closed · Opens ${open}`;
}

// Today's hours from a weekly table, in the user's timezone (passed
// in; defaults to Justin's home timezone). The `now` parameter is
// only for tests (a fixed date makes the result deterministic);
// callers pass nothing and it uses the current time.
export function extractTodayHours(
	haystack: string,
	timezone?: string | null,
	now: Date = new Date(),
): string | undefined {
	const weekly = parseWeeklyHours(haystack);
	if (weekly.size === 0) return undefined;
	const tz = resolveTimezone(timezone);
	const weekdayName = new Intl.DateTimeFormat("en-US", {
		timeZone: tz,
		weekday: "long",
	}).format(now);
	const today = DAY_NUM[weekdayName.toLowerCase()];
	if (today === undefined) return undefined;
	const entry = weekly.get(today);
	if (!entry) return undefined;
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone: tz,
		hourCycle: "h23",
		hour: "numeric",
		minute: "numeric",
	}).formatToParts(now);
	const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
	const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
	return formatTodayHours(entry.open, entry.close, hour * 60 + minute);
}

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
	timezone?: string | null,
	now: Date = new Date(),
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
	// Hours for the current day only (Justin's 2026-12-04 request —
	// not the full weekly table). The weekly table is parsed and
	// today's row is shown with its open/closed status, in the user's
	// timezone; when the snippets carry no weekly table, the one-line
	// status ("Open · Closes 12 AM") is used instead.
	const hours = extractTodayHours(haystack, timezone, now) ?? extractHours(haystack);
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
	// Prefer the store's own result, but show whatever Tavily has —
	// even a gas-station photo — rather than nothing (Justin's
	// 2026-12-04 instruction). Only when Tavily returned no image at
	// all is there no photo.
	const image =
		candidates.find((r) => r.thumbnail?.src)?.thumbnail?.src ??
		(results ?? []).find((r) => r.thumbnail?.src)?.thumbnail?.src;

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
