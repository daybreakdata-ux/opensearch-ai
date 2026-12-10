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

export interface BrandIdentity {
	website: string;
	colors: string[];
	logoUrl: string | null;
	logoCandidates: string[];
	fonts: string[];
	themeColor: string | null;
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
	brand: BrandIdentity | null;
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
		brand: null,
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

// --- Brand identity from the business's own site ---------------------------
// Snippets never carry colors/logos, so a researched build used to invent
// a generic palette + logo tile (Moon Fabricating). Fetch the official
// site HTML (guarded, capped) and extract dominant colors, logo asset
// URLs, and font cues as binding identity.

const isPrivateHost = (host: string): boolean => {
	const h = host.toLowerCase();
	if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return true;
	const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
	if (m) {
		const [a, b] = [Number(m[1]), Number(m[2])];
		return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31)
			|| (a === 192 && b === 168) || (a === 169 && b === 254);
	}
	return h.includes(":"); // IPv6 literal: refuse rather than parse ranges
};

const normalizeHex = (raw: string): string | null => {
	let h = raw.replace(/^#/, "").toLowerCase();
	if (h.length === 3) h = h.split("").map((c) => c + c).join("");
	if (!/^[0-9a-f]{6}$/.test(h)) return null;
	return `#${h}`;
};

const isNeutral = (hex: string): boolean => {
	const r = parseInt(hex.slice(1, 3), 16);
	const g = parseInt(hex.slice(3, 5), 16);
	const b = parseInt(hex.slice(5, 7), 16);
	return Math.max(r, g, b) - Math.min(r, g, b) < 18;
};

export const parseBrandIdentity = (html: string, baseUrl: string): BrandIdentity => {
	const resolve = (u: string): string | null => {
		try {
			const abs = new URL(u, baseUrl);
			return /^https?:$/.test(abs.protocol) && !isPrivateHost(abs.hostname) ? abs.toString() : null;
		} catch { return null; }
	};
	const themeMatch = html.match(/<meta[^>]+name=["']theme-color["'][^>]+content=["']([^"']+)["']/i)
		|| html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']theme-color["']/i);
	const themeColor = themeMatch ? normalizeHex(themeMatch[1].trim()) : null;

	const counts = new Map<string, number>();
	for (const m of Array.from(html.matchAll(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g))) {
		const hex = normalizeHex(m[0]);
		if (!hex || isNeutral(hex)) continue;
		counts.set(hex, (counts.get(hex) ?? 0) + 1);
	}
	const colors = Array.from(counts.entries())
		.sort((a, b) => b[1] - a[1])
		.map(([hex]) => hex)
		.slice(0, 6);
	if (themeColor && !isNeutral(themeColor) && !colors.includes(themeColor)) colors.unshift(themeColor);

	const logoCandidates: string[] = [];
	const pushLogo = (u: string | null) => {
		if (u && !logoCandidates.includes(u) && logoCandidates.length < 6) logoCandidates.push(u);
	};
	// <img> whose src/alt/class/id says logo, then header/nav images.
	const imgs = Array.from(html.matchAll(/<img\b[^>]*>/gi)).map((m) => m[0]);
	for (const tag of imgs) {
		const src = tag.match(/\bsrc=["']([^"']+)["']/i)?.[1];
		if (src && /logo/i.test(tag)) pushLogo(resolve(src));
	}
	const headerHtml = html.match(/<(?:header|nav)\b[\s\S]{0,6000}?<\/(?:header|nav)>/i)?.[0] ?? "";
	for (const m of Array.from(headerHtml.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi))) {
		pushLogo(resolve(m[1]));
	}
	const ogImage = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1];
	if (ogImage) pushLogo(resolve(ogImage));
	for (const m of Array.from(html.matchAll(/<link\b[^>]*rel=["'][^"']*(?:apple-touch-icon|icon)[^"']*["'][^>]*>/gi))) {
		const href = m[0].match(/\bhref=["']([^"']+)["']/i)?.[1];
		if (href) pushLogo(resolve(href));
	}

	const fonts: string[] = [];
	for (const href of Array.from(html.matchAll(/fonts\.googleapis\.com\/css2?\?[^"']+/gi))) {
		for (const m of Array.from(href[0].matchAll(/family=([^&]+)/gi))) {
			for (const fam of decodeURIComponent(m[1]).split("|")) {
				const name = fam.split(":")[0].replace(/\+/g, " ").trim();
				if (name && !fonts.includes(name)) fonts.push(name);
			}
		}
	}
	for (const m of Array.from(html.matchAll(/font-family\s*:\s*([^;}"']+)/gi))) {
		const name = m[1].split(",")[0].replace(/["']/g, "").trim();
		if (name && !/^(inherit|initial|sans-serif|serif|monospace|system-ui|-apple-system)$/i.test(name)
			&& !fonts.includes(name) && fonts.length < 4) fonts.push(name);
	}

	// Prefer same-host logo assets over staging/dev hosts.
	let baseHost = "";
	try { baseHost = new URL(baseUrl).hostname; } catch { /* ignore */ }
	logoCandidates.sort((a, b) => {
		const rank = (u: string) => { try { return new URL(u).hostname === baseHost ? 0 : 1; } catch { return 1; } };
		return rank(a) - rank(b);
	});
	return {
		website: baseUrl,
		colors: colors.slice(0, 6),
		logoUrl: logoCandidates[0] ?? null,
		logoCandidates,
		fonts: fonts.slice(0, 4),
		themeColor,
	};
};

export const fetchBrandIdentity = async (website: string): Promise<BrandIdentity | null> => {
	// Branding URL is often a deep link that 404s; fall back to root.
	const direct = await fetchBrandIdentityOnce(website);
	if (direct && (direct.colors.length || direct.logoUrl)) return direct;
	try {
		const root = new URL(website).origin + "/";
		if (root !== website) return (await fetchBrandIdentityOnce(root)) ?? direct;
	} catch { /* keep direct */ }
	return direct;
};

const fetchBrandIdentityOnce = async (website: string): Promise<BrandIdentity | null> => {
	let url: URL;
	try { url = new URL(website); } catch { return null; }
	if (!/^https?:$/.test(url.protocol) || isPrivateHost(url.hostname) || url.username) return null;
	try {
		let current = url.toString();
		for (let hop = 0; hop < 4; hop++) {
			const res = await fetch(current, {
				redirect: "manual",
				headers: { "User-Agent": "Mozilla/5.0 (compatible; OrionResearch/1.0)", Accept: "text/html" },
				signal: AbortSignal.timeout(8000),
			});
			if ([301, 302, 303, 307, 308].includes(res.status)) {
				const loc = res.headers.get("location");
				if (!loc) return null;
				const next = new URL(loc, current);
				if (!/^https?:$/.test(next.protocol) || isPrivateHost(next.hostname)) return null;
				current = next.toString();
				continue;
			}
			if (!res.ok) return null;
			if (!/text\/html|application\/xhtml/i.test(res.headers.get("content-type") ?? "")) return null;
			const text = (await res.text()).slice(0, 512_000);
			return parseBrandIdentity(text, current);
		}
		return null;
	} catch {
		return null;
	}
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

	const brief = extractBrief(input, sources);
	if (brief.branding) {
		brief.brand = await fetchBrandIdentity(brief.branding);
		if (!brief.brand || (!brief.brand.colors.length && !brief.brand.logoUrl)) {
			if (!brief.missing.includes("brand identity")) brief.missing.push("brand identity");
		}
	}
	return { brief, queriesUsed };
};
