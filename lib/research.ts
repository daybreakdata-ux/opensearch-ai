// Business research for Orion Build: runs a few targeted Tavily searches
// (same API and whole-query re-ranking approach as app/actions.ts) and
// extracts a structured brief strictly from the returned snippet text.
// Nothing here invents facts: a field that no snippet supports is null
// and listed in `missing`, and differing values across sources are
// reported in `conflicts` instead of silently picking one as truth.

export interface ResearchInput {
	query?: string;
	business?: string;
	location?: string;
	purpose?: string;
}

export interface ResearchSource {
	title: string;
	url: string;
	snippet: string;
}

export interface ResearchFact {
	label: string;
	value: string;
	sourceUrl: string;
}

export interface ResearchBrief {
	summary: string;
	facts: ResearchFact[];
	services: string[];
	hours: string | null;
	phone: string | null;
	address: string | null;
	reviews: string | null;
	branding: string | null;
	conflicts: string[];
	missing: string[];
	sources: ResearchSource[];
}

interface TavilyResult {
	title: string;
	url: string;
	content: string;
	score?: number;
}

const TAVILY_TIMEOUT_MS = 12000;
const MAX_SOURCES = 12;

// Same stopword / significant-word ranking as app/actions.ts: results
// matching every significant word of the query outrank partial matches.
const QUERY_STOPWORDS = new Set([
	"the", "a", "an", "and", "or", "of", "to", "in", "on", "at", "for",
	"is", "are", "was", "were", "who", "what", "where", "when", "why",
	"how", "do", "does", "did", "can", "could", "should", "would",
	"best", "near", "by", "with", "from", "services", "hours", "contact",
	"phone", "address", "reviews", "rating",
]);
const significantWords = (text: string) =>
	text
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter((w) => w.length > 1 && !QUERY_STOPWORDS.has(w));

const fetchTavily = async (searchQuery: string): Promise<TavilyResult[] | null> => {
	try {
		const response = await fetch("https://api.tavily.com/search", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				api_key: process.env.TAVILY_API_KEY,
				query: searchQuery,
				max_results: 6,
				search_depth: "basic",
				include_images: false,
			}),
			signal: AbortSignal.timeout(TAVILY_TIMEOUT_MS),
		});
		if (!response.ok) {
			console.error(`[research] Tavily failed ${response.status} for "${searchQuery}"`);
			return null;
		}
		const data = (await response.json()) as { results?: TavilyResult[] };
		const results = (data.results ?? []).filter(
			(r) => r && typeof r.url === "string" && typeof r.content === "string",
		);
		const words = significantWords(searchQuery);
		if (words.length > 0) {
			const matchCount = (r: TavilyResult) => {
				const text = `${r.title ?? ""} ${r.content}`.toLowerCase();
				return words.filter((w) => text.includes(w)).length;
			};
			results.sort((a, b) => matchCount(b) - matchCount(a));
		}
		return results;
	} catch (e) {
		console.error(`[research] Tavily error for "${searchQuery}"`, e);
		return null;
	}
};

export const buildResearchQueries = (input: ResearchInput): string[] => {
	const subject = (input.business || input.query || "").trim();
	const base = [subject, input.location?.trim()].filter(Boolean).join(" ");
	const queries = [
		base,
		input.purpose?.trim()
			? `${base} ${input.purpose.trim()} services`
			: `${base} services`,
		`${base} hours contact phone address`,
		`${base} reviews rating`,
	];
	return Array.from(new Set(queries.map((q) => q.slice(0, 300)))).filter(Boolean);
};

// --- Extraction (snippet text only) ---------------------------------------

const clean = (s: string) => s.replace(/\s+/g, " ").trim().replace(/[.;,]+$/, "");

const PHONE_RE =
	/(?:\+?1[\s.-]?)?\(?([2-9]\d{2})\)?[\s.-](\d{3})[\s.-](\d{4})\b/g;
const HOURS_RES = [
	/\b(?:Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun)(?:day)?(?:\s*[-–—]\s*(?:Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun)(?:day)?)?\s*:?\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)\s*(?:[-–—]|to)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi,
	/\bhours?\s*:\s*[^.;\n]{3,80}/gi,
	/\bopen\s+24\s+hours\b/gi,
	/\bopen\s+(?:daily\s+)?(?:from\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)\s*(?:[-–—]|to|until)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi,
];
const ADDRESS_RE =
	/\b\d{1,6}\s+(?:[A-Z0-9][A-Za-z0-9.'-]*\s+){0,5}?(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Court|Ct|Highway|Hwy|Parkway|Pkwy|Way|Place|Pl)\b\.?(?:\s*,\s*[A-Z][A-Za-z.'-]*(?:\s+[A-Z][A-Za-z.'-]*){0,3})?(?:\s*,\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?)?/g;
const RATING_RE = /\b(\d(?:\.\d)?)\s*(?:\/\s*5|stars?\b|out of 5\b)/i;
const REVIEW_COUNT_RE = /\b([\d,]+)\s+reviews?\b/i;
const SERVICES_RE =
	/(?:services?\s+(?:include|including)|we\s+(?:offer|provide)|offers?|offering|provides?|providing|speciali[sz](?:e|es|ing)\s+in)\s*:?\s+([^.;\n]{3,200})/gi;

interface Found {
	value: string;
	sourceUrl: string;
}

const dedupeFound = (found: Found[], key: (v: string) => string): Found[] => {
	const seen = new Set<string>();
	return found.filter((f) => {
		const k = key(f.value);
		if (seen.has(k)) return false;
		seen.add(k);
		return true;
	});
};

export const extractBrief = (
	input: ResearchInput,
	sources: ResearchSource[],
): ResearchBrief => {
	const phones: Found[] = [];
	const hoursFound: Found[] = [];
	const addresses: Found[] = [];
	const reviewsFound: Found[] = [];
	const services: string[] = [];

	for (const source of sources) {
		const text = `${source.title}. ${source.snippet}`;
		for (const m of Array.from(text.matchAll(PHONE_RE))) {
			phones.push({ value: `(${m[1]}) ${m[2]}-${m[3]}`, sourceUrl: source.url });
		}
		for (const re of HOURS_RES) {
			for (const m of Array.from(text.matchAll(re))) {
				hoursFound.push({ value: clean(m[0]), sourceUrl: source.url });
			}
		}
		for (const m of Array.from(text.matchAll(ADDRESS_RE))) {
			const value = clean(m[0]);
			// A bare "123 Main St" with no city/state/zip is still a
			// snippet-supported address fragment; keep it, it is labeled.
			if (value.length >= 8) addresses.push({ value, sourceUrl: source.url });
		}
		const rating = text.match(RATING_RE);
		const count = text.match(REVIEW_COUNT_RE);
		if (rating || count) {
			const parts: string[] = [];
			if (rating) parts.push(`${rating[1]} stars`);
			if (count) parts.push(`${count[1]} reviews`);
			reviewsFound.push({ value: parts.join(", "), sourceUrl: source.url });
		}
		for (const m of Array.from(text.matchAll(SERVICES_RE))) {
			for (const part of m[1].split(/,|\band\b|&|\|/)) {
				const svc = clean(part.replace(/^(?:and\s+|including\s+)/i, ""));
				if (
					svc.length >= 3 &&
					svc.length <= 60 &&
					!/^(?:more|etc|the|a|an|our|your|you|we|it|this)$/i.test(svc) &&
					!services.some((s) => s.toLowerCase() === svc.toLowerCase())
				) {
					services.push(svc);
				}
			}
		}
	}

	const uniqPhones = dedupeFound(phones, (v) => v.replace(/\D/g, ""));
	const uniqHours = dedupeFound(hoursFound, (v) => v.toLowerCase());
	const uniqAddresses = dedupeFound(addresses, (v) => v.toLowerCase());
	const uniqReviews = dedupeFound(reviewsFound, (v) => v.toLowerCase());

	// Branding/website: first source whose hostname contains a significant
	// word of the business/query (likely the business's own site).
	const subjectWords = significantWords(input.business || input.query || "");
	let branding: string | null = null;
	for (const source of sources) {
		try {
			const host = new URL(source.url).hostname.toLowerCase().replace(/[^a-z0-9]/g, "");
			if (subjectWords.some((w) => w.length >= 3 && host.includes(w))) {
				branding = source.url;
				break;
			}
		} catch {
			// unparsable URL; skip
		}
	}

	const facts: ResearchFact[] = [];
	const addFacts = (label: string, found: Found[]) => {
		for (const f of found.slice(0, 4)) {
			facts.push({ label, value: f.value, sourceUrl: f.sourceUrl });
		}
	};
	addFacts("phone", uniqPhones);
	addFacts("address", uniqAddresses);
	addFacts("hours", uniqHours);
	addFacts("reviews", uniqReviews);
	if (branding) facts.push({ label: "website", value: branding, sourceUrl: branding });

	const conflicts: string[] = [];
	const noteConflict = (label: string, found: Found[]) => {
		if (found.length > 1) {
			conflicts.push(
				`Sources list different ${label} values: ${found
					.slice(0, 4)
					.map((f) => `"${f.value}" (${f.sourceUrl})`)
					.join("; ")}`,
			);
		}
	};
	noteConflict("phone", uniqPhones);
	noteConflict("address", uniqAddresses);
	noteConflict("hours", uniqHours);
	noteConflict("reviews", uniqReviews);

	const cappedServices = services.slice(0, 12);
	const brief: ResearchBrief = {
		summary: "",
		facts,
		services: cappedServices,
		hours: uniqHours[0]?.value ?? null,
		phone: uniqPhones[0]?.value ?? null,
		address: uniqAddresses[0]?.value ?? null,
		reviews: uniqReviews[0]?.value ?? null,
		branding,
		conflicts,
		missing: [],
		sources,
	};
	if (!brief.phone) brief.missing.push("phone");
	if (!brief.address) brief.missing.push("address");
	if (!brief.hours) brief.missing.push("hours");
	if (!brief.reviews) brief.missing.push("reviews");
	if (cappedServices.length === 0) brief.missing.push("services");
	if (!branding) brief.missing.push("branding");

	// Summary: verbatim-ish sentences from the top snippets, preferring
	// ones that mention the subject. Explicitly framed as source-derived.
	const sentences: string[] = [];
	for (const source of sources) {
		for (const raw of source.snippet.split(/(?<=[.!?])\s+/)) {
			const s = clean(raw);
			if (s.length < 30 || s.length > 280) continue;
			if (subjectWords.length > 0 && !subjectWords.some((w) => s.toLowerCase().includes(w))) continue;
			if (sentences.some((x) => x.toLowerCase() === s.toLowerCase())) continue;
			sentences.push(s);
			if (sentences.length >= 3) break;
		}
		if (sentences.length >= 3) break;
	}
	brief.summary =
		sentences.length > 0
			? `Based on search result snippets: ${sentences.join(". ")}.`.slice(0, 900)
			: sources.length > 0
				? "Search returned results, but no snippet sentence clearly described the subject; see sources."
				: "No search results found for this subject; all fields are missing.";

	return brief;
};

export const runResearch = async (
	input: ResearchInput,
): Promise<{ brief: ResearchBrief; queriesUsed: string[] } | null> => {
	const queriesUsed = buildResearchQueries(input);
	const settled = await Promise.all(queriesUsed.map((q) => fetchTavily(q)));
	if (settled.every((r) => r === null)) return null;

	const seen = new Set<string>();
	const sources: ResearchSource[] = [];
	// Round-robin across queries so each angle (services, hours, reviews)
	// is represented before the cap, rather than the first query filling it.
	const lists = settled.map((r) => r ?? []);
	for (let i = 0; sources.length < MAX_SOURCES; i++) {
		let added = false;
		for (const list of lists) {
			const r = list[i];
			if (!r) continue;
			added = true;
			const key = r.url.replace(/\/$/, "").toLowerCase();
			if (seen.has(key)) continue;
			seen.add(key);
			sources.push({
				title: clean(r.title ?? ""),
				url: r.url,
				snippet: clean(r.content).slice(0, 600),
			});
			if (sources.length >= MAX_SOURCES) break;
		}
		if (!added) break;
	}

	return { brief: extractBrief(input, sources), queriesUsed };
};
