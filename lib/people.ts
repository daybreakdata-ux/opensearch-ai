// People/contact lookup (Justin's 2026-12-26 request): when asked
// for a named person's phone number, Orion digs itself — multi-query
// search across public people-search/directory sources, page fetches
// where allowed, candidate extraction, corroboration scoring — and
// answers with the number. Publicly listed info only; no paywall
// circumvention (blocked/paywalled pages just contribute their
// public search snippet).

import type { PeopleQuery, ReversePhoneQuery } from "./people-intent";

export interface PeopleSource {
	title: string;
	url: string;
	description: string;
}

export interface PhoneCandidate {
	number: string; // (AAA) BBB-CCCC
	digits: string;
	score: number;
	sourceIndexes: number[]; // indexes into sources[]
}

export interface AddressCandidate {
	address: string; // "1119 S Buckeye St, Kokomo, IN 46902"
	score: number;
	sourceIndexes: number[];
}

export interface PeopleResult {
	name: string;
	place: string | null;
	wantsPhone: boolean;
	wantsAddress: boolean;
	candidates: PhoneCandidate[];
	addresses: AddressCandidate[];
	age: number | null;
	sources: PeopleSource[];
	checked: string[]; // directory names actually searched
	closest: string | null; // corroborated place/relative info when no number
}

const PEOPLE_DOMAINS: { domain: string; label: string }[] = [
	{ domain: "truepeoplesearch.com", label: "TruePeopleSearch" },
	{ domain: "fastpeoplesearch.com", label: "FastPeopleSearch" },
	{ domain: "thatsthem.com", label: "ThatsThem" },
	{ domain: "usphonebook.com", label: "USPhoneBook" },
	{ domain: "whitepages.com", label: "Whitepages" },
	{ domain: "spokeo.com", label: "Spokeo" },
	{ domain: "anywho.com", label: "AnyWho" },
	{ domain: "411.com", label: "411" },
	{ domain: "unmask.com", label: "UnMask" },
	{ domain: "information.com", label: "Information.com" },
	{ domain: "fastbackgroundcheck.com", label: "FastBackgroundCheck" },
	{ domain: "peoplesearchnow.com", label: "PeopleSearchNow" },
	{ domain: "smartbackgroundchecks.com", label: "SmartBackgroundChecks" },
	{ domain: "radaris.com", label: "Radaris" },
	{ domain: "veripages.com", label: "Veripages" },
	{ domain: "beenverified.com", label: "BeenVerified" },
	{ domain: "peoplefinders.com", label: "PeopleFinders" },
];

const TOLL_FREE = new Set(["800", "888", "877", "866", "855", "844", "833"]);
const PHONE_RE =
	/(?:\+?1[\s.-]?)?\(?([2-9]\d{2})\)?[\s.-](\d{3})[\s.-](\d{4})\b/g;

const formatNumber = (digits: string) =>
	`(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;

const STREET_SUFFIXES: Record<string, string> = {
	street: "St", st: "St", avenue: "Ave", ave: "Ave", road: "Rd", rd: "Rd",
	drive: "Dr", dr: "Dr", lane: "Ln", ln: "Ln", court: "Ct", ct: "Ct",
	boulevard: "Blvd", blvd: "Blvd", place: "Pl", pl: "Pl", way: "Way",
	trail: "Trl", trl: "Trl", circle: "Cir", cir: "Cir", highway: "Hwy",
	hwy: "Hwy", parkway: "Pkwy", pkwy: "Pkwy", terrace: "Ter", ter: "Ter",
	alley: "Aly", aly: "Aly", square: "Sq", sq: "Sq", pike: "Pike",
	route: "Route", rte: "Route", point: "Pt", pt: "Pt",
};
const STATE_ABBR: Record<string, string> = {
	alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR",
	california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE",
	florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID",
	illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS",
	kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD",
	massachusetts: "MA", michigan: "MI", minnesota: "MN",
	mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE",
	nevada: "NV", "new hampshire": "NH", "new jersey": "NJ",
	"new mexico": "NM", "new york": "NY", "north carolina": "NC",
	"north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR",
	pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC",
	"south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT",
	vermont: "VT", virginia: "VA", washington: "WA",
	"west virginia": "WV", wisconsin: "WI", wyoming: "WY",
};
const SUFFIX_RE = Object.keys(STREET_SUFFIXES)
	.sort((a, b) => b.length - a.length)
	.join("|");
const STATE_RE = [
	...Object.keys(STATE_ABBR).sort((a, b) => b.length - a.length),
	"[A-Z]{2}",
].join("|");
// "1119 S Buckeye Street, Kokomo, IN 46902" / "2839 Heritage Dr Kokomo IN 46901"
const ADDRESS_RE = new RegExp(
	`\\b(\\d{1,6})\\s+([A-Za-z0-9.'-]+(?:\\s+[A-Za-z0-9.'-]+){0,4}?\\s+(?:${SUFFIX_RE}))\\.?(?:\\s+\\d{1,4})?(?:\\s+(?:Apt|Apartment|Unit|Ste|Suite|Lot|Trlr|Trailer|#)\\s*[A-Za-z0-9-]+)?\\s*,?\\s+([A-Za-z.'-]+(?:\\s+[A-Za-z.'-]+){0,2}?)\\s*,?\\s+(${STATE_RE})\\b\\.?\\s*(\\d{5}(?:-\\d{4})?)?`,
	"gi",
);
const POBOX_RE = new RegExp(
	`\\b(P\\.?\\s?O\\.?\\s+Box\\s+\\d{1,6})\\s*,?\\s+([A-Za-z.'-]+(?:\\s+[A-Za-z.'-]+){0,2}?)\\s*,?\\s+(${STATE_RE})\\b\\.?\\s*(\\d{5}(?:-\\d{4})?)?`,
	"gi",
);

const titleWord = (w: string) =>
	/^(n|s|e|w|ne|nw|se|sw)$/i.test(w)
		? w.toUpperCase()
		: w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();

/** Normalize an extracted address; variants of the same address
 * ("Street" vs "St", ZIP+4 vs ZIP) dedupe to one candidate. */
function normalizeAddress(
	street: string,
	city: string,
	state: string,
	zip?: string,
): { display: string; key: string; city: string } | null {
	const words = street.trim().replace(/\s+/g, " ").split(" ");
	const suffix = STREET_SUFFIXES[words[words.length - 1].toLowerCase().replace(/\.$/, "")];
	if (suffix) words[words.length - 1] = suffix;
	const streetNorm = words.map(titleWord).join(" ");
	const cityNorm = city.trim().replace(/\s+/g, " ").split(" ").map(titleWord).join(" ");
	if (!cityNorm || cityNorm.length < 2) return null;
	const stateNorm =
		STATE_ABBR[state.toLowerCase()] ?? state.toUpperCase();
	const zip5 = zip ? zip.slice(0, 5) : "";
	const display = `${streetNorm}, ${cityNorm}, ${stateNorm}${zip5 ? " " + zip5 : ""}`;
	return {
		display,
		key: display.toLowerCase().replace(/\b(st|ave|rd|dr|ln|ct|blvd|pl|trl|cir|hwy|pkwy|ter|aly|sq|pt)\b/g, (m) => m),
		city: cityNorm.toLowerCase(),
	};
}

interface RawResult {
	title: string;
	url: string;
	content: string;
}

const tavily = async (query: string): Promise<RawResult[]> => {
	if (!process.env.TAVILY_API_KEY) return [];
	try {
		const res = await fetch("https://api.tavily.com/search", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				api_key: process.env.TAVILY_API_KEY,
				query,
				max_results: 6,
				search_depth: "basic",
				include_images: false,
			}),
			signal: AbortSignal.timeout(15000),
		});
		if (!res.ok) return [];
		const data = (await res.json()) as {
			results?: { title: string; url: string; content: string }[];
		};
		return data.results ?? [];
	} catch {
		return [];
	}
};

const stripHtml = (html: string) =>
	html
		.replace(/<script[\s\S]*?<\/script>/gi, " ")
		.replace(/<style[\s\S]*?<\/style>/gi, " ")
		.replace(/<[^>]+>/g, " ")
		.replace(/&nbsp;|&#160;/g, " ")
		.replace(/&amp;/g, "&")
		.replace(/\s+/g, " ");

const fetchPageText = async (url: string): Promise<string> => {
	try {
		const res = await fetch(url, {
			headers: {
				"User-Agent":
					"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
				Accept: "text/html",
			},
			signal: AbortSignal.timeout(8000),
			redirect: "follow",
		});
		if (!res.ok) return "";
		const type = res.headers.get("content-type") ?? "";
		if (!type.includes("html") && !type.includes("text")) return "";
		return stripHtml((await res.text()).slice(0, 600_000)).slice(0, 120_000);
	} catch {
		return "";
	}
};

const domainOf = (url: string) => {
	try {
		return new URL(url).hostname.replace(/^www\./, "");
	} catch {
		return "";
	}
};

export async function lookupPerson(
	pq: PeopleQuery,
): Promise<PeopleResult | null> {
	const placePart = pq.place ?? "";
	const queries = [
		`"${pq.name}" ${placePart} phone number`,
		`"${pq.name}" ${placePart} ${PEOPLE_DOMAINS.slice(0, 6)
			.map((d) => `site:${d.domain}`)
			.join(" OR ")}`,
		`"${pq.name}" ${placePart} ${PEOPLE_DOMAINS.slice(6, 12)
			.map((d) => `site:${d.domain}`)
			.join(" OR ")}`,
		`"${pq.name}" ${placePart} ${PEOPLE_DOMAINS.slice(12)
			.map((d) => `site:${d.domain}`)
			.join(" OR ")}`,
		`"${pq.name.split(" ").reverse().join(", ")}" ${placePart}`,
		`"${pq.name}" ${placePart} relatives address`,
		`"${pq.name}" ${placePart} "current address" OR "address history" OR "lives at"`,
	];
	const batches = await Promise.all(queries.map(tavily));
	const seen = new Set<string>();
	const raw: RawResult[] = [];
	for (const batch of batches)
		for (const r of batch) {
			if (!r.url || seen.has(r.url)) continue;
			seen.add(r.url);
			raw.push(r);
		}
	if (raw.length === 0) return null;

	// Fetch the most relevant public pages (people directories first,
	// name in title/snippet) for full text; snippets alone often
	// truncate the number list.
	const nameLower = pq.name.toLowerCase();
	const lastName = pq.name.split(" ").pop()!.toLowerCase();
	const rank = (r: RawResult) => {
		const text = `${r.title} ${r.content}`.toLowerCase();
		let s = 0;
		if (PEOPLE_DOMAINS.some((d) => domainOf(r.url).endsWith(d.domain)))
			s += 3;
		if (text.includes(nameLower)) s += 3;
		else if (text.includes(lastName)) s += 1;
		if (pq.place && text.includes(pq.place.split(" ")[0].toLowerCase()))
			s += 2;
		return s;
	};
	const ranked = [...raw].sort((a, b) => rank(b) - rank(a));
	const toFetch = ranked.slice(0, 8);
	const pageTexts = await Promise.all(toFetch.map((r) => fetchPageText(r.url)));
	const textByUrl = new Map<string, string>();
	toFetch.forEach((r, i) => {
		if (pageTexts[i]) textByUrl.set(r.url, pageTexts[i]);
	});

	// Score every candidate number by corroboration.
	const cityWord = pq.place?.split(" ")[0].toLowerCase() ?? "";
	const stateWord =
		pq.place && pq.place.split(" ").length > 1
			? pq.place.split(" ").slice(1).join(" ").toLowerCase()
			: "";
	interface Acc {
		digits: string;
		score: number;
		domains: Set<string>;
		urls: Set<string>;
	}
	const acc = new Map<string, Acc>();
	const consider = (text: string, url: string) => {
		const lower = text.toLowerCase();
		for (const m of Array.from(text.matchAll(PHONE_RE))) {
			const digits = `${m[1]}${m[2]}${m[3]}`;
			if (TOLL_FREE.has(m[1])) continue;
			if (/^(\d)\1{9}$/.test(digits)) continue;
			const idx = m.index ?? 0;
			const window = lower.slice(Math.max(0, idx - 400), idx + 400);
			let score = 0;
			if (window.includes(nameLower)) score += 4;
			else if (window.includes(lastName)) score += 1;
			else continue; // number with no name nearby is not evidence
			if (cityWord && window.includes(cityWord)) score += 2;
			if (stateWord && window.includes(stateWord)) score += 1;
			if (PEOPLE_DOMAINS.some((d) => domainOf(url).endsWith(d.domain)))
				score += 2;
			// "belongs to <someone else>" — a relative's number, not theirs.
			const owner = window.match(/belongs to ([a-z]+ [a-z]+)/);
			if (owner && owner[1] !== nameLower) continue;
			if (score <= 0) continue;
			const a = acc.get(digits) ?? {
				digits,
				score: 0,
				domains: new Set<string>(),
				urls: new Set<string>(),
			};
			// Each distinct domain corroborates; repeats on one page don't.
			if (!a.domains.has(domainOf(url))) {
				a.score += score;
				a.domains.add(domainOf(url));
			}
			a.urls.add(url);
			acc.set(digits, a);
		}
	};
	// Score candidate street addresses the same way: name/city
	// corroboration across distinct domains, relatives excluded.
	interface AddrAcc {
		display: string;
		score: number;
		domains: Set<string>;
		urls: Set<string>;
	}
	const addrAcc = new Map<string, AddrAcc>();
	let age: number | null = null;
	const considerAddresses = (text: string, url: string) => {
		const lower = text.toLowerCase();
		if (age === null) {
			const am = lower.match(new RegExp(`${nameLower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^.]{0,80}?\\bage\\s*:?\\s*(\\d{2})\\b`));
			if (am) age = Number(am[1]);
		}
		const hits: { street: string; city: string; state: string; zip?: string; index: number }[] = [];
		for (const m of Array.from(text.matchAll(ADDRESS_RE)))
			hits.push({ street: `${m[1]} ${m[2]}`, city: m[3], state: m[4], zip: m[5], index: m.index ?? 0 });
		for (const m of Array.from(text.matchAll(POBOX_RE)))
			hits.push({ street: m[1].replace(/\s+/g, " "), city: m[2], state: m[3], zip: m[4], index: m.index ?? 0 });
		for (const hit of hits) {
			const norm = normalizeAddress(hit.street, hit.city, hit.state, hit.zip);
			if (!norm) continue;
			const window = lower.slice(Math.max(0, hit.index - 400), hit.index + 400);
			let score = 0;
			if (window.includes(nameLower)) score += 4;
			else if (window.includes(lastName)) score += 1;
			else continue; // address with no name nearby is not evidence
			if (cityWord && norm.city === cityWord) score += 3;
			else if (cityWord && window.includes(cityWord)) score += 1;
			else if (cityWord) score -= 2; // different town than asked
			if (stateWord && window.includes(stateWord)) score += 1;
			if (PEOPLE_DOMAINS.some((d) => domainOf(url).endsWith(d.domain)))
				score += 2;
			const before = lower.slice(Math.max(0, hit.index - 160), hit.index);
			if (/current address|lives at|resides|home address|mailing address/.test(before))
				score += 2;
			if (/address history|previously lived|used to live|former address/.test(before))
				score -= 1;
			// A relative's address, not theirs.
			const owner = window.match(/belongs to ([a-z]+ [a-z]+)/);
			if (owner && owner[1] !== nameLower) continue;
			if (score <= 2) continue;
			const a = addrAcc.get(norm.key) ?? {
				display: norm.display,
				score: 0,
				domains: new Set<string>(),
				urls: new Set<string>(),
			};
			if (!a.domains.has(domainOf(url))) {
				a.score += score;
				a.domains.add(domainOf(url));
			}
			a.urls.add(url);
			addrAcc.set(norm.key, a);
		}
	};
	for (const r of ranked) {
		consider(`${r.title} ${r.content}`, r.url);
		considerAddresses(`${r.title} ${r.content}`, r.url);
		const page = textByUrl.get(r.url);
		if (page) {
			consider(page, r.url);
			considerAddresses(page, r.url);
		}
	}
	const topAddresses = Array.from(addrAcc.values())
		.sort((a, b) => b.score - a.score || b.domains.size - a.domains.size)
		.slice(0, 4);

	const top = Array.from(acc.values())
		.sort((a, b) => b.score - a.score || b.domains.size - a.domains.size)
		.slice(0, 5);

	// Sources shown to the user: pages that contributed a candidate,
	// else the best-matching records.
	const contributing = new Set<string>();
	top.forEach((c) => c.urls.forEach((u: string) => contributing.add(u)));
	topAddresses.forEach((c) => c.urls.forEach((u: string) => contributing.add(u)));
	const sourceRaw = (
		contributing.size
			? ranked.filter((r) => contributing.has(r.url))
			: ranked.filter((r) =>
					`${r.title} ${r.content}`.toLowerCase().includes(lastName),
				)
	).slice(0, 10);
	const sources: PeopleSource[] = sourceRaw.map((r) => ({
		title: r.title,
		url: r.url,
		description: r.content,
	}));
	const indexByUrl = new Map(sources.map((s, i) => [s.url, i]));

	const candidates: PhoneCandidate[] = top.map((c) => ({
		number: formatNumber(c.digits),
		digits: c.digits,
		score: c.score,
		sourceIndexes: Array.from(c.urls)
			.map((u) => indexByUrl.get(u))
			.filter((i): i is number => i !== undefined),
	}));

	const addresses: AddressCandidate[] = topAddresses.map((c) => ({
		address: c.display,
		score: c.score,
		sourceIndexes: Array.from(c.urls)
			.map((u) => indexByUrl.get(u))
			.filter((i): i is number => i !== undefined),
	}));

	// Closest corroborated info when no number surfaces: where records
	// place them / who they're related to, from the best snippets.
	let closest: string | null = null;
	if (candidates.length === 0 || addresses.length === 0) {
		const bits: string[] = [];
		for (const r of sourceRaw.slice(0, 4)) {
			const text = `${r.title} ${r.content}`;
			const rel = text.match(/relatives?(?: include|:)? ([^.]{5,90})/i);
			if (rel && !bits.some((b) => b.includes(rel[1].trim().slice(0, 20))))
				bits.push(`relatives listed include ${rel[1].trim()}`);
			if (bits.length >= 2) break;
		}
		closest = bits.length ? bits.join("; ") : null;
	}

	return {
		name: pq.name,
		place: pq.place,
		wantsPhone: pq.wantsPhone,
		wantsAddress: pq.wantsAddress,
		candidates,
		addresses,
		age,
		sources,
		checked: PEOPLE_DOMAINS.map((d) => d.label),
		closest,
	};
}

/** Deterministic answer text. Covers everything asked — phone
 * and/or address — and says so explicitly when a half isn't
 * publicly listed instead of silently omitting it. Citations
 * follow the house rule: [n] only when 2+ visible sources. */
export function peopleAnswer(result: PeopleResult): string {
	const cite = (indexes: number[]) =>
		result.sources.length >= 2 && indexes.length
			? " " + indexes.map((i) => `[${i + 1}]`).join("")
			: "";
	const where = result.place ? ` of ${result.place}` : "";
	const checked = result.checked.join(", ");
	const sections: string[] = [];
	const both = result.wantsPhone && result.wantsAddress;

	if (result.wantsPhone) {
		if (result.candidates.length === 0) {
			sections.push(
				`No publicly listed phone number for ${result.name}${where} turned up. ` +
					`I checked ${checked} and general web records.` +
					(result.closest ? ` Closest records: ${result.closest}.` : ""),
			);
		} else {
			const [best, ...rest] = result.candidates;
			const corroboration =
				best.sourceIndexes.length >= 2
					? `listed for ${result.name}${where} across ${best.sourceIndexes.length} public directories`
					: `listed for ${result.name}${where} in public directory records`;
			let text = `${both ? "**Phone:** " : ""}**${best.number}** — ${corroboration}.${cite(best.sourceIndexes)}`;
			if (rest.length) {
				text += `\n\nOther numbers in public records for ${result.name}:`;
				for (const c of rest)
					text += `\n- ${c.number}${cite(c.sourceIndexes)}`;
			}
			sections.push(text);
		}
	}

	if (result.wantsAddress) {
		if (result.addresses.length === 0) {
			sections.push(
				`${both ? "**Address:** " : ""}No publicly listed street address for ${result.name}${where} turned up in the directories checked (${checked}).` +
					(result.closest
						? ` Closest records: ${result.closest}.`
						: result.place
							? ` Records place them in ${result.place}, but no street address is listed publicly.`
							: ""),
			);
		} else {
			const [best, ...rest] = result.addresses;
			const corroboration =
				best.sourceIndexes.length >= 2
					? `listed for ${result.name}${where} across ${best.sourceIndexes.length} public directories`
					: `listed for ${result.name}${where} in public directory records`;
			let text = `${both ? "**Address:** " : ""}**${best.address}** — ${corroboration}.${cite(best.sourceIndexes)}`;
			if (rest.length) {
				text += `\n\nOther addresses in public records for ${result.name}:`;
				for (const c of rest)
					text += `\n- ${c.address}${cite(c.sourceIndexes)}`;
			}
			sections.push(text);
		}
	}

	if (result.age !== null)
		sections.push(`Age listed as ${result.age}.`);

	let text = sections.join("\n\n");
	if (
		(result.wantsPhone && result.candidates.length > 1) ||
		(result.wantsAddress && result.addresses.length > 1)
	)
		text += `\n\nDirectory listings can be outdated — if the first doesn't reach them, try the others in order.`;
	if (
		(result.wantsPhone && result.candidates.length === 0) ||
		(result.wantsAddress && result.addresses.length === 0)
	)
		text += `\n\nIf you know a middle initial, approximate age, or a relative's name, that can narrow it to the right record.`;
	return text;
}

// ------------------------------------------------------------------
// Reverse phone lookup (Justin, 2026-12-31): a bare number or
// "who's number is it" deep-searches the same public directories
// for who the number is publicly listed to. Same rules as people
// lookup: publicly listed info only, corroboration scoring across
// distinct domains, ranked candidates when records conflict, and
// an explicit not-publicly-listed answer — never the "I do not
// have access to private personal data" deflection.

export interface OwnerCandidate {
	name: string;
	score: number;
	sourceIndexes: number[];
}

export interface LocationCandidate {
	label: string; // "Kokomo, IN"
	score: number;
	sourceIndexes: number[];
}

export interface ReversePhoneResult {
	digits: string;
	formatted: string;
	owners: OwnerCandidate[];
	locations: LocationCandidate[];
	addresses: AddressCandidate[];
	carrier: string | null;
	lineType: string | null;
	spamReports: string | null;
	sources: PeopleSource[];
	checked: string[];
	searchFailed: boolean;
}

const NAME_WORD = String.raw`[A-Z][a-z]+(?:['-][A-Z]?[a-z]+)?`;
const NAME_RE_SRC = String.raw`(${NAME_WORD}(?:\s+[A-Z]\.?)?(?:\s+${NAME_WORD}){1,3}(?:\s+(?:Jr|Sr|II|III|IV)\.?)?)`;
const OWNER_PATTERNS: { re: RegExp; score: number }[] = [
	{ re: new RegExp(String.raw`[Bb]elongs to\s+${NAME_RE_SRC}`), score: 6 },
	{ re: new RegExp(String.raw`[Oo]wner(?:\s+name)?\s*(?:is|:)\s*${NAME_RE_SRC}`), score: 6 },
	{ re: new RegExp(String.raw`[Rr]egistered to\s+${NAME_RE_SRC}`), score: 6 },
	{ re: new RegExp(String.raw`[Ss]ubscriber\s*(?:is|:)\s*${NAME_RE_SRC}`), score: 5 },
	{ re: new RegExp(String.raw`[Nn]ame\s*:\s*${NAME_RE_SRC}`), score: 5 },
	{ re: new RegExp(String.raw`[Cc]aller(?:\s+name)?\s*(?:is|:)\s*${NAME_RE_SRC}`), score: 5 },
	{ re: new RegExp(String.raw`[Pp]hone number (?:for|of)\s+${NAME_RE_SRC}`), score: 5 },
	{ re: new RegExp(String.raw`${NAME_RE_SRC}['’]s phone number`), score: 5 },
	{ re: new RegExp(String.raw`[Aa]ssociated with\s+${NAME_RE_SRC}`), score: 4 },
	{ re: new RegExp(String.raw`${NAME_RE_SRC},\s*age\s+\d{2}\b`), score: 4 },
	{ re: new RegExp(String.raw`^${NAME_RE_SRC}\s+in\s+[A-Z][a-z]+,\s*[A-Z]{2}\b`), score: 4 },
];

const NOT_A_NAME =
	/\b(phone|number|lookup|search|people|directory|address|history|relatives|current|previous|carrier|wireless|landline|mobile|cellular|voip|spam|scam|unknown|private|reverse|caller|report|reports|whitepages|spokeo|anywho|unmask|radaris|beenverified|information|verizon|t-mobile|at&t|sprint|google|voice|textnow|bandwidth|level|inteliquent|peerless|onvoy|sinch|twilio)\b/i;
const STATE_ABBRS = new Set(Object.values(STATE_ABBR));

const cleanOwnerName = (raw: string): string | null => {
	let name = raw.trim().replace(/\s+/g, " ").replace(/[.,]+$/g, "");
	// "John Smith In Kokomo" style over-capture: cut at a place word.
	name = name.replace(/\s+(In|Of|From|At|The|And)\s+.*$/, "").trim();
	const words = name.split(" ");
	if (words.length < 2 || words.length > 5) return null;
	if (NOT_A_NAME.test(name)) return null;
	// A state name as the last word means this is a place, not a person.
	if (STATE_ABBR[words[words.length - 1].toLowerCase()]) return null;
	if (words.some((w) => STATE_ABBRS.has(w))) return null;
	return name;
};

export async function lookupPhoneNumber(
	rq: ReversePhoneQuery,
): Promise<ReversePhoneResult> {
	const { digits, formatted } = rq;
	const dashed = `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
	const base: ReversePhoneResult = {
		digits,
		formatted,
		owners: [],
		locations: [],
		addresses: [],
		carrier: null,
		lineType: null,
		spamReports: null,
		sources: [],
		checked: PEOPLE_DOMAINS.map((d) => d.label),
		searchFailed: false,
	};
	const siteGroup = (from: number, to: number) =>
		PEOPLE_DOMAINS.slice(from, to)
			.map((d) => `site:${d.domain}`)
			.join(" OR ");
	const queries = [
		`"${dashed}"`,
		`"${formatted}" OR "${digits}"`,
		`"${dashed}" belongs to OR owner OR "phone number for"`,
		`"${dashed}" ${siteGroup(0, 6)}`,
		`"${dashed}" ${siteGroup(6, 12)}`,
		`"${dashed}" ${siteGroup(12, PEOPLE_DOMAINS.length)}`,
		`"${dashed}" carrier OR spam OR scam OR caller OR robocall`,
	];
	const batches = await Promise.all(queries.map(tavily));
	const seen = new Set<string>();
	const raw: RawResult[] = [];
	for (const batch of batches)
		for (const r of batch) {
			if (!r.url || seen.has(r.url)) continue;
			seen.add(r.url);
			raw.push(r);
		}
	if (raw.length === 0) return { ...base, searchFailed: true };

	// The target number in any format, for windowing evidence.
	const targetRe = new RegExp(
		String.raw`(?:\+?1[\s.-]?)?\(?${digits.slice(0, 3)}\)?[\s.-]?${digits.slice(3, 6)}[\s.-]?${digits.slice(6)}`,
		"g",
	);
	const hasTarget = (text: string) => {
		targetRe.lastIndex = 0;
		return targetRe.test(text);
	};
	const rank = (r: RawResult) => {
		let s = 0;
		if (PEOPLE_DOMAINS.some((d) => domainOf(r.url).endsWith(d.domain)))
			s += 3;
		if (hasTarget(`${r.title} ${r.content}`)) s += 3;
		if (/\b(belongs to|owner|registered to)\b/i.test(r.content)) s += 2;
		return s;
	};
	const ranked = [...raw].sort((a, b) => rank(b) - rank(a));
	const toFetch = ranked.slice(0, 8);
	const pageTexts = await Promise.all(toFetch.map((r) => fetchPageText(r.url)));
	const textByUrl = new Map<string, string>();
	toFetch.forEach((r, i) => {
		if (pageTexts[i]) textByUrl.set(r.url, pageTexts[i]);
	});

	interface Acc {
		label: string;
		byDomain: Map<string, number>;
		urls: Set<string>;
	}
	const newAcc = (label: string): Acc => ({
		label,
		byDomain: new Map(),
		urls: new Set(),
	});
	const addTo = (
		map: Map<string, Acc>,
		key: string,
		label: string,
		score: number,
		url: string,
	) => {
		const a = map.get(key) ?? newAcc(label);
		const domain = domainOf(url);
		// Each distinct domain corroborates once, at its best score.
		if (score > (a.byDomain.get(domain) ?? 0))
			a.byDomain.set(domain, score);
		a.urls.add(url);
		map.set(key, a);
	};
	const total = (a: Acc) =>
		Array.from(a.byDomain.values()).reduce((x, y) => x + y, 0);

	const ownerAcc = new Map<string, Acc>();
	const locationAcc = new Map<string, Acc>();
	const addrAcc = new Map<string, Acc>();
	const contributing = new Set<string>();
	let carrier: string | null = null;
	let lineType: string | null = null;
	let spamReports: string | null = null;

	const considerWindow = (window: string, url: string, isTitle: boolean) => {
		const directory = PEOPLE_DOMAINS.some((d) =>
			domainOf(url).endsWith(d.domain),
		);
		const bonus = directory ? 2 : 0;
		for (const { re, score } of OWNER_PATTERNS) {
			const m = window.match(re);
			if (!m) continue;
			const name = cleanOwnerName(m[1]);
			if (!name) continue;
			// A relative's name next to the number is not the owner.
			const before = window.slice(0, m.index ?? 0).toLowerCase();
			if (/relatives?(?: include|:)?[^.]{0,60}$/.test(before)) continue;
			addTo(ownerAcc, name.toLowerCase(), name, score + bonus, url);
			contributing.add(url);
		}
		// Location: "Kokomo, IN" / "Kokomo, Indiana" near the number.
		for (const m of Array.from(
			window.matchAll(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}),\s*([A-Z]{2})\b/g),
		)) {
			if (!STATE_ABBRS.has(m[2])) continue;
			const city = m[1].trim();
			if (NOT_A_NAME.test(city) || city.split(" ").length > 3) continue;
			const label = `${city}, ${m[2]}`;
			addTo(locationAcc, label.toLowerCase(), label, 3 + bonus, url);
			contributing.add(url);
		}
		for (const m of Array.from(
			window.matchAll(
				/\bin\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}),\s*(Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming)\b/g,
			),
		)) {
			const label = `${m[1].trim()}, ${STATE_ABBR[m[2].toLowerCase()]}`;
			addTo(locationAcc, label.toLowerCase(), label, 3 + bonus, url);
			contributing.add(url);
		}
		// Street address publicly listed with the number.
		const hits: { street: string; city: string; state: string; zip?: string }[] = [];
		for (const m of Array.from(window.matchAll(ADDRESS_RE)))
			hits.push({ street: `${m[1]} ${m[2]}`, city: m[3], state: m[4], zip: m[5] });
		for (const m of Array.from(window.matchAll(POBOX_RE)))
			hits.push({ street: m[1].replace(/\s+/g, " "), city: m[2], state: m[3], zip: m[4] });
		for (const hit of hits) {
			const norm = normalizeAddress(hit.street, hit.city, hit.state, hit.zip);
			if (!norm) continue;
			addTo(addrAcc, norm.key, norm.display, 4 + bonus, url);
			contributing.add(url);
		}
		if (!carrier) {
			const cm = window.match(
				/(?:[Cc]arrier|[Pp]rovider|[Nn]etwork)\s*(?::|is)\s*([A-Z][A-Za-z0-9&.'-]*(?:\s+[A-Z][A-Za-z0-9&.'-]*){0,3})/,
			);
			if (cm) {
				carrier = cm[1]
					.replace(/\s+(Wireless|Phone|Number|Type|Location).*$/i, (s) =>
						s.toLowerCase().includes("wireless") && cm[1].split(" ").length > 1
							? " Wireless"
							: "",
					)
					.trim();
				if (carrier) contributing.add(url);
				else carrier = null;
			}
		}
		if (!lineType) {
			const lm =
				window.match(
					/(?:line type|phone type|type)\s*(?::|is)\s*(wireless|landline|voip|mobile|cellular)/i,
				) ?? window.match(/\b(wireless|landline|voip)\s+(?:phone|number|line)\b/i);
			if (lm) {
				lineType =
					lm[1].toLowerCase() === "voip"
						? "VoIP"
						: lm[1].charAt(0).toUpperCase() + lm[1].slice(1).toLowerCase();
				contributing.add(url);
			}
		}
		if (!spamReports) {
			const sm = window.match(
				/(\d+)\s+(?:spam|scam|robocall|telemarketer)?\s*reports?\b/i,
			);
			if (sm && Number(sm[1]) > 0) {
				spamReports = `${sm[1]} spam/scam report${sm[1] === "1" ? "" : "s"}`;
				contributing.add(url);
			} else if (/\b(spam|scam|robocall|telemarketer)\b/i.test(window) && !isTitle) {
				// Mentioned as spam/scam somewhere in the record, no count.
				spamReports = "flagged in spam/scam reports";
				contributing.add(url);
			}
		}
	};

	const considerText = (text: string, url: string, isTitle = false) => {
		targetRe.lastIndex = 0;
		const hits = Array.from(text.matchAll(targetRe));
		if (hits.length === 0) {
			// Snippet about the number without printing it (title had
			// it, body names the owner): still evidence, whole text.
			if (!isTitle && text.length <= 1200) considerWindow(text, url, isTitle);
			return;
		}
		for (const hit of hits.slice(0, 6)) {
			const idx = hit.index ?? 0;
			considerWindow(
				text.slice(Math.max(0, idx - 500), idx + 500),
				url,
				isTitle,
			);
		}
	};

	for (const r of ranked) {
		considerText(r.title, r.url, true);
		considerText(r.content, r.url);
		const page = textByUrl.get(r.url);
		if (page) considerText(page, r.url);
	}

	const sortAcc = (map: Map<string, Acc>) =>
		Array.from(map.values()).sort(
			(a, b) => total(b) - total(a) || b.byDomain.size - a.byDomain.size,
		);
	const topOwners = sortAcc(ownerAcc).slice(0, 4);
	const topLocations = sortAcc(locationAcc).slice(0, 3);
	const topAddresses = sortAcc(addrAcc).slice(0, 3);

	const sourceRaw = (
		contributing.size
			? ranked.filter((r) => contributing.has(r.url))
			: ranked.filter((r) => hasTarget(`${r.title} ${r.content}`))
	).slice(0, 10);
	const sources: PeopleSource[] = sourceRaw.map((r) => ({
		title: r.title,
		url: r.url,
		description: r.content,
	}));
	const indexByUrl = new Map(sources.map((s, i) => [s.url, i]));
	const indexes = (a: Acc) =>
		Array.from(a.urls)
			.map((u) => indexByUrl.get(u))
			.filter((i): i is number => i !== undefined);

	return {
		...base,
		owners: topOwners.map((a) => ({
			name: a.label,
			score: total(a),
			sourceIndexes: indexes(a),
		})),
		locations: topLocations.map((a) => ({
			label: a.label,
			score: total(a),
			sourceIndexes: indexes(a),
		})),
		addresses: topAddresses.map((a) => ({
			address: a.label,
			score: total(a),
			sourceIndexes: indexes(a),
		})),
		carrier,
		lineType,
		spamReports,
		sources,
	};
}

/** Deterministic reverse-lookup answer: Owner / Location /
 * Address sections, everything covered, explicit not-listed per
 * section — never a deflection. Citations [n] only with 2+
 * visible sources (house rule). */
export function reversePhoneAnswer(result: ReversePhoneResult): string {
	const cite = (indexes: number[]) =>
		result.sources.length >= 2 && indexes.length
			? " " + indexes.map((i) => `[${i + 1}]`).join("")
			: "";
	const checked = result.checked.join(", ");
	if (result.searchFailed)
		return `I couldn't reach the public directory sources to look up **${result.formatted}** just now. Try again in a moment and I'll dig through ${checked} and general web records for who it's listed to.`;

	const sections: string[] = [];
	if (result.owners.length === 0) {
		sections.push(
			`**Owner:** No publicly listed owner for **${result.formatted}** turned up. ` +
				`I checked ${checked} and general web records for that exact number.`,
		);
	} else {
		const [best, ...rest] = result.owners;
		const corroboration =
			best.sourceIndexes.length >= 2
				? `publicly listed to that name across ${best.sourceIndexes.length} directories`
				: `publicly listed to that name in directory records`;
		let text = `**Owner:** **${best.name}** — ${result.formatted} is ${corroboration}.${cite(best.sourceIndexes)}`;
		if (rest.length) {
			text += `\n\nOther names in public records for this number (listings can be outdated or reassigned):`;
			for (const o of rest) text += `\n- ${o.name}${cite(o.sourceIndexes)}`;
		}
		sections.push(text);
	}

	if (result.locations.length) {
		const [best, ...rest] = result.locations;
		let text = `**Location:** **${best.label}**${cite(best.sourceIndexes)}`;
		if (rest.length)
			text += ` (also listed: ${rest.map((l) => l.label).join("; ")})`;
		sections.push(text);
	} else {
		sections.push(
			`**Location:** No publicly listed location for ${result.formatted} in the directories checked.`,
		);
	}

	if (result.addresses.length) {
		const [best, ...rest] = result.addresses;
		let text = `**Address:** **${best.address}**${cite(best.sourceIndexes)}`;
		if (rest.length) {
			text += `\n\nOther addresses in public records for this number:`;
			for (const a of rest) text += `\n- ${a.address}${cite(a.sourceIndexes)}`;
		}
		sections.push(text);
	} else {
		sections.push(
			`**Address:** No publicly listed street address for ${result.formatted} in the directories checked (${checked}).`,
		);
	}

	const lineBits = [
		result.lineType ? `${result.lineType} line` : null,
		result.carrier ? `carrier listed as ${result.carrier}` : null,
		result.spamReports,
	].filter(Boolean);
	if (lineBits.length) sections.push(`**Line:** ${lineBits.join("; ")}.`);

	if (result.owners.length === 0)
		sections.push(
			`Numbers that aren't in public directories are usually unlisted cell/VoIP lines or recently reassigned. If it called or texted you, tell me what it said and I can help judge whether it's spam.`,
		);
	return sections.join("\n\n");
}
