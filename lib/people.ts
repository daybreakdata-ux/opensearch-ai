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
	domains: number; // distinct directories corroborating it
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
	// Conflicting/weak evidence that looks like different people
	// with the same name: ask which record matches instead of
	// asserting a possibly-wrong number (Justin, 2027-01-01).
	needsClarification: boolean;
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
// Area-code geography as a sanity signal (Justin, 2027-01-01: a
// 765 number's "location" came back Cincinnati, OH — the carrier's
// city, not the owner's). 765 is Indiana; a listing placing the
// owner in the area code's state is likelier than one that doesn't.
// Ported numbers exist, so this only nudges scores, never excludes.
// Midwest + common codes; unknown codes simply don't vote.
const AREA_CODE_STATE: Record<string, string> = {
	"219": "IN", "260": "IN", "317": "IN", "463": "IN", "574": "IN",
	"765": "IN", "812": "IN", "930": "IN",
	"216": "OH", "220": "OH", "234": "OH", "283": "OH", "326": "OH",
	"330": "OH", "380": "OH", "419": "OH", "440": "OH", "513": "OH",
	"567": "OH", "614": "OH", "740": "OH", "937": "OH",
	"217": "IL", "224": "IL", "309": "IL", "312": "IL", "331": "IL",
	"447": "IL", "464": "IL", "618": "IL", "630": "IL", "708": "IL",
	"773": "IL", "779": "IL", "815": "IL", "847": "IL", "872": "IL",
	"502": "KY", "606": "KY", "859": "KY", "270": "KY", "364": "KY",
	"231": "MI", "248": "MI", "269": "MI", "313": "MI", "517": "MI",
	"586": "MI", "616": "MI", "734": "MI", "810": "MI", "906": "MI",
	"947": "MI", "989": "MI",
	"212": "NY", "347": "NY", "516": "NY", "585": "NY", "607": "NY",
	"631": "NY", "646": "NY", "716": "NY", "718": "NY", "845": "NY",
	"914": "NY", "917": "NY", "929": "NY",
	"213": "CA", "310": "CA", "323": "CA", "408": "CA", "415": "CA",
	"424": "CA", "510": "CA", "562": "CA", "619": "CA", "626": "CA",
	"650": "CA", "657": "CA", "714": "CA", "747": "CA", "760": "CA",
	"805": "CA", "818": "CA", "831": "CA", "858": "CA", "909": "CA",
	"916": "CA", "925": "CA", "949": "CA", "951": "CA",
	"214": "TX", "281": "TX", "346": "TX", "409": "TX", "430": "TX",
	"469": "TX", "512": "TX", "682": "TX", "713": "TX", "726": "TX",
	"737": "TX", "806": "TX", "817": "TX", "830": "TX", "832": "TX",
	"903": "TX", "915": "TX", "936": "TX", "940": "TX", "956": "TX",
	"972": "TX", "979": "TX",
	"305": "FL", "321": "FL", "352": "FL", "386": "FL", "407": "FL",
	"561": "FL", "727": "FL", "754": "FL", "772": "FL", "786": "FL",
	"813": "FL", "850": "FL", "863": "FL", "904": "FL", "941": "FL",
	"954": "FL",
};
const areaCodeState = (digits: string) => AREA_CODE_STATE[digits.slice(0, 3)] ?? null;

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
	// Exact quoted name + quoted city/state (Justin, 2027-01-01:
	// one Google search showed the correct owner while Orion's
	// looser queries surfaced wrong records). Unquoted place words
	// let search engines return same-name people in other towns.
	const placeWords = placePart.split(/\s+/).filter(Boolean);
	const stateWordQ = placeWords.length
		? placeWords[placeWords.length - 1]
		: "";
	const cityPart = placeWords.slice(0, -1).join(" ") || placePart;
	const exactPlace = placePart
		? `"${cityPart}" "${stateWordQ}"`
		: "";
	const queries = [
		`"${pq.name}" ${exactPlace} phone number`,
		`"${pq.name}" ${exactPlace} "phone numbers" OR "current address"`,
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
	// Tight name<->number evidence (Justin, 2027-01-01: forward
	// lookup returned entirely wrong owners while one Google
	// search showed the correct one). Directory pages list the
	// target, relatives, neighbors, and same-name strangers with
	// their numbers all on one page; the old +/-400-char window
	// credited any number on such a page to the target. Now the
	// full name must sit close BEFORE the number in the same
	// record block, a relatives/other-owner marker between the
	// name and the number disqualifies it, and each domain
	// corroborates once at its best score.
	const placeStateAbbr = stateWord
		? (STATE_ABBR[stateWord] ?? (stateWord.length === 2 ? stateWord.toUpperCase() : null))
		: null;
	const reversedName = pq.name.split(" ").reverse().join(", ").toLowerCase();
	interface Acc {
		digits: string;
		byDomain: Map<string, number>;
		urls: Set<string>;
	}
	const acc = new Map<string, Acc>();
	const accTotal = (a: { byDomain: Map<string, number> }) =>
		Array.from(a.byDomain.values()).reduce((x, y) => x + y, 0);
	// Distance from the last full-name mention before `idx`, or -1.
	// Also reports whether a relatives/other-owner marker sits
	// between that mention and `idx` (the number/address then
	// belongs to the relative, not the target).
	const nameEvidence = (lower: string, idx: number) => {
		const before = lower.slice(Math.max(0, idx - 350), idx);
		const at = Math.max(
			before.lastIndexOf(nameLower),
			before.lastIndexOf(reversedName),
		);
		if (at === -1) return null;
		const segment = before.slice(at);
		if (
			/\b(relatives?|associates?|neighbors?|household members?)\b[^.]{0,40}(include|:)/.test(
				segment.slice(nameLower.length),
			)
		)
			return null;
		const owner = segment.match(
			/(?:belongs to|owner(?: name)?(?: is|:)|registered to)\s+([a-z]+(?: [a-z]\.?)? [a-z]+)/,
		);
		if (owner && !nameLower.startsWith(owner[1].replace(/ [a-z]\.? /, " ")))
			return null;
		return { distance: before.length - at, segment };
	};
	const consider = (text: string, url: string) => {
		const lower = text.toLowerCase();
		for (const m of Array.from(text.matchAll(PHONE_RE))) {
			const digits = `${m[1]}${m[2]}${m[3]}`;
			if (TOLL_FREE.has(m[1])) continue;
			if (/^(\d)\1{9}$/.test(digits)) continue;
			const idx = m.index ?? 0;
			const ev = nameEvidence(lower, idx);
			if (!ev) continue; // no tight name evidence: not theirs
			const window = lower.slice(Math.max(0, idx - 350), idx + 200);
			let score = 4;
			score += ev.distance < 120 ? 3 : ev.distance < 220 ? 2 : 1;
			if (cityWord && window.includes(cityWord)) score += 2;
			else if (cityWord && /,\s*[a-z]{2}\b/.test(window)) score -= 3;
			if (stateWord && window.includes(stateWord)) score += 1;
			const acState = areaCodeState(digits);
			if (placeStateAbbr && acState)
				score += acState === placeStateAbbr ? 2 : -3;
			if (PEOPLE_DOMAINS.some((d) => domainOf(url).endsWith(d.domain)))
				score += 2;
			if (score <= 3) continue;
			const a = acc.get(digits) ?? {
				digits,
				byDomain: new Map<string, number>(),
				urls: new Set<string>(),
			};
			const domain = domainOf(url);
			if (score > (a.byDomain.get(domain) ?? 0))
				a.byDomain.set(domain, score);
			a.urls.add(url);
			acc.set(digits, a);
		}
	};
	// Addresses get the same tight treatment: full name close
	// before the address in the same record, relatives excluded,
	// city/area consistency scored, best-per-domain corroboration.
	interface AddrAcc {
		display: string;
		byDomain: Map<string, number>;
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
			const ev = nameEvidence(lower, hit.index);
			if (!ev) continue;
			const window = lower.slice(Math.max(0, hit.index - 350), hit.index + 200);
			let score = 4;
			score += ev.distance < 120 ? 3 : ev.distance < 220 ? 2 : 1;
			if (cityWord && norm.city === cityWord) score += 3;
			else if (cityWord && window.includes(cityWord)) score += 1;
			else if (cityWord) score -= 3; // different town than asked
			if (stateWord && window.includes(stateWord)) score += 1;
			if (PEOPLE_DOMAINS.some((d) => domainOf(url).endsWith(d.domain)))
				score += 2;
			const before = lower.slice(Math.max(0, hit.index - 160), hit.index);
			if (/current address|lives at|resides|home address|mailing address/.test(before))
				score += 2;
			if (/address history|previously lived|used to live|former address/.test(before))
				score -= 1;
			if (score <= 4) continue;
			const a = addrAcc.get(norm.key) ?? {
				display: norm.display,
				byDomain: new Map<string, number>(),
				urls: new Set<string>(),
			};
			const domain = domainOf(url);
			if (score > (a.byDomain.get(domain) ?? 0))
				a.byDomain.set(domain, score);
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
		.sort((a, b) => accTotal(b) - accTotal(a) || b.byDomain.size - a.byDomain.size)
		.slice(0, 4);

	let top = Array.from(acc.values())
		.sort((a, b) => accTotal(b) - accTotal(a) || b.byDomain.size - a.byDomain.size)
		.slice(0, 5);

	// Clarification reply picking an option by number: that record
	// leads, and we answer it directly instead of asking again.
	let clarified = false;
	if (pq.clarification) {
		const opt = pq.clarification.match(/^(?:option\s*)?([1-9])$/i)
			?? pq.clarification.match(/^(?:the\s+)?(first|second|third|fourth)(?:\s+one)?$/i);
		if (opt) {
			const idx = /^\d$/.test(opt[1])
				? Number(opt[1]) - 1
				: ["first", "second", "third", "fourth"].indexOf(opt[1].toLowerCase());
			if (top[idx]) {
				top = [top[idx], ...top.filter((_, i) => i !== idx)];
				clarified = true;
			}
		} else clarified = true; // city reply already narrowed place
	}

	// Ask instead of asserting when the top records look like
	// different same-name people: scores tied AND (no place was
	// given, or the numbers' area codes point at different states).
	// Multiple numbers for the SAME person in the same area don't
	// trigger it — those are just listed in order.
	let needsClarification = false;
	if (!clarified && top.length >= 2) {
		const [a, b] = top;
		const tied = accTotal(b) >= accTotal(a) * 0.75;
		const aState = areaCodeState(a.digits);
		const bState = areaCodeState(b.digits);
		const differentPeople =
			!pq.place || (aState && bState && aState !== bState);
		needsClarification = Boolean(tied && differentPeople);
	}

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
		score: accTotal(c),
		domains: c.byDomain.size,
		sourceIndexes: Array.from(c.urls)
			.map((u) => indexByUrl.get(u))
			.filter((i): i is number => i !== undefined),
	}));

	const addresses: AddressCandidate[] = topAddresses.map((c) => ({
		address: c.display,
		score: accTotal(c),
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
		needsClarification,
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

	// Conflicting same-name records (Justin, 2027-01-01): ask
	// which listing matches instead of confidently asserting a
	// number that may belong to a different person. The reply
	// (option number or city) resolves it via conversation
	// context — see parsePeopleClarificationReply.
	if (result.needsClarification && result.candidates.length >= 2) {
		const options = result.candidates
			.slice(0, 4)
			.map((c, i) => {
				const st = areaCodeState(c.digits);
				const geo = st ? ` — ${c.digits.slice(0, 3)} area code (${st})` : "";
				const corr =
					c.domains >= 2
						? `, listed in ${c.domains} directories`
						: ", listed in 1 directory";
				return `${i + 1}. **${c.number}**${geo}${corr}${cite(c.sourceIndexes)}`;
			})
			.join("\n");
		let text =
			`I found a few different listings for **${result.name}**, and they don't line up with each other — they may be different people with the same name, so I don't want to hand you the wrong number:\n\n${options}`;
		if (result.addresses.length)
			text += `\n\nAddresses in these records: ${result.addresses
				.slice(0, 3)
				.map((a) => a.address)
				.join("; ")}.`;
		text += `\n\nWhich one matches? Reply with the number, or tell me their city/state, approximate age, or a relative's name and I'll narrow it to the right record.`;
		return text;
	}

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

// One coherent record for the number: a name plus only the
// locations/addresses that were tied to THAT name in the same
// source record (Justin, 2027-01-01: the old answer mixed
// Theodore Stephenson with addresses in TN/IN/OR from other
// people's records — "the info is sparatic, the address don't
// match each other"). Evidence is grouped per candidate, never
// pooled across records.
export interface ReverseCandidate {
	name: string;
	score: number;
	domains: number; // distinct directories listing this name
	locations: LocationCandidate[];
	addresses: AddressCandidate[];
	sourceIndexes: number[];
}

export interface ReversePhoneResult {
	digits: string;
	formatted: string;
	candidates: ReverseCandidate[];
	owners: OwnerCandidate[];
	locations: LocationCandidate[];
	addresses: AddressCandidate[];
	carrier: string | null;
	lineType: string | null;
	spamReports: string | null;
	sources: PeopleSource[];
	checked: string[];
	searchFailed: boolean;
	// Multiple plausible records that conflict: ask which matches
	// instead of dumping a mixed answer (Justin, 2027-01-01).
	needsClarification: boolean;
	// The clarification reply picked this candidate (index into
	// candidates), or -1 when the reply matched nothing.
	selectedIndex: number | null;
	clarificationReply: string | null;
	// Reply was "don't know": answer with the best-supported
	// record, labeled as uncertain.
	uncertain: boolean;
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

// Stripped HTML glues words together ("Danielle Fillmoreinclude"
// — surname + "include" from "Relatives include", Justin's
// 2027-01-01 screenshot). Cut known glue suffixes off name words.
const GLUE_SUFFIXES = [
	"including", "includes", "include", "relatives", "relative",
	"addresses", "address", "associated", "previous", "current",
	"lives", "lived", "known", "alias", "phone", "number",
	"numbers", "years", "year", "age", "also", "and", "the",
];
const unglueWord = (w: string): string => {
	const lower = w.toLowerCase();
	for (const suffix of GLUE_SUFFIXES) {
		if (
			lower.endsWith(suffix) &&
			lower.length - suffix.length >= 3 &&
			lower !== suffix
		) {
			const stem = w.slice(0, w.length - suffix.length);
			return stem.charAt(0).toUpperCase() + stem.slice(1);
		}
	}
	return w;
};

const cleanOwnerName = (raw: string): string | null => {
	let name = raw.trim().replace(/\s+/g, " ").replace(/[.,]+$/g, "");
	// "John Smith In Kokomo" style over-capture: cut at a place word.
	name = name.replace(/\s+(In|Of|From|At|The|And)\s+.*$/, "").trim();
	const words = name.split(" ").map(unglueWord);
	name = words.join(" ");
	if (words.length < 2 || words.length > 5) return null;
	if (words.some((w) => w.length > 16)) return null;
	if (NOT_A_NAME.test(name)) return null;
	// A state name as the last word means this is a place, not a person.
	if (STATE_ABBR[words[words.length - 1].toLowerCase()]) return null;
	if (words.some((w) => STATE_ABBRS.has(w))) return null;
	return name;
};

// "John Q Sample" and "John Sample" are the same candidate.
const candidateKey = (name: string) => {
	const words = name
		.toLowerCase()
		.replace(/\./g, "")
		.split(/\s+/)
		.filter((w) => !/^(jr|sr|ii|iii|iv)$/.test(w));
	if (words.length >= 3 && words[1].length === 1)
		words.splice(1, 1);
	return words.join(" ");
};

export async function lookupPhoneNumber(
	rq: ReversePhoneQuery,
): Promise<ReversePhoneResult> {
	const { digits, formatted } = rq;
	const dashed = `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
	const base: ReversePhoneResult = {
		digits,
		formatted,
		candidates: [],
		owners: [],
		locations: [],
		addresses: [],
		carrier: null,
		lineType: null,
		spamReports: null,
		sources: [],
		checked: PEOPLE_DOMAINS.map((d) => d.label),
		searchFailed: false,
		needsClarification: false,
		selectedIndex: null,
		clarificationReply: rq.clarification ?? null,
		uncertain: false,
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

	// Per-candidate grouping: locations/addresses attach to the
	// nearest name in the same evidence window, so one record's
	// address is never presented as another record's.
	interface CandidateAcc {
		name: string;
		byDomain: Map<string, number>;
		urls: Set<string>;
		locations: Map<string, Acc>;
		addresses: Map<string, Acc>;
	}
	const candidateAcc = new Map<string, CandidateAcc>();
	const orphanLocations = new Map<string, Acc>();
	const orphanAddresses = new Map<string, Acc>();
	const contributing = new Set<string>();
	let carrier: string | null = null;
	let lineType: string | null = null;
	let spamReports: string | null = null;
	const acState = areaCodeState(digits);

	const considerWindow = (
		window: string,
		url: string,
		isTitle: boolean,
		numberAt: number,
	) => {
		const directory = PEOPLE_DOMAINS.some((d) =>
			domainOf(url).endsWith(d.domain),
		);
		const bonus = directory ? 2 : 0;
		// Evidence farther from the number mention counts less.
		const proximity = (index: number) => {
			const dist = Math.abs(index - numberAt);
			return dist < 150 ? 2 : dist < 300 ? 1 : dist > 600 ? -2 : 0;
		};

		// Carrier first: its city (Cincinnati Bell) must never
		// become the owner's location.
		let windowCarrier: string | null = null;
		const cm = window.match(
			/(?:[Cc]arrier|[Pp]rovider|[Nn]etwork)\s*(?::|is)\s*([A-Z][A-Za-z0-9&.'-]*(?:\s+[A-Z][A-Za-z0-9&.'-]*){0,3})/,
		);
		if (cm) {
			windowCarrier = cm[1]
				.replace(/\s+(Phone|Number|Type|Location|Line).*$/i, "")
				.replace(/\.+$/g, "")
				.trim();
			if (!carrier && windowCarrier) {
				carrier = windowCarrier;
				contributing.add(url);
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
			// Only an actual report count or an explicit flagged/
			// reported-as-spam statement — a page merely mentioning
			// the word "spam" ("check if this number is spam") is
			// not evidence, and produced dangling fragments.
			const sm = window.match(
				/(\d+)\s+(?:spam|scam|robocall|telemarketer)?\s*reports?\b/i,
			);
			if (sm && Number(sm[1]) > 0) {
				spamReports = `${sm[1]} spam/scam report${sm[1] === "1" ? "" : "s"}`;
				contributing.add(url);
			} else if (
				/\b(flagged|reported|marked|identified|listed)\b[^.]{0,40}\b(spam|scam|robocall|telemarketer)\b/i.test(
					window,
				) ||
				/\bspam (?:risk|score)\s*(?::|is)\s*(high|medium)\b/i.test(window)
			) {
				spamReports = "flagged in spam/scam reports";
				contributing.add(url);
			}
		}

		// Names in this window, with positions for grouping.
		interface NameHit {
			name: string;
			key: string;
			index: number;
		}
		const nameHits: NameHit[] = [];
		for (const { re, score } of OWNER_PATTERNS) {
			const m = window.match(re);
			if (!m) continue;
			const name = cleanOwnerName(m[1]);
			if (!name) continue;
			const index = (m.index ?? 0) + m[0].indexOf(m[1]);
			// A relative's name next to the number is not the owner.
			const before = window.slice(0, m.index ?? 0).toLowerCase();
			if (/relatives?(?: include|:)?[^.]{0,60}$/.test(before)) continue;
			const key = candidateKey(name);
			const cand = candidateAcc.get(key) ?? {
				name,
				byDomain: new Map<string, number>(),
				urls: new Set<string>(),
				locations: new Map<string, Acc>(),
				addresses: new Map<string, Acc>(),
			};
			if (name.length > cand.name.length) cand.name = name;
			const domain = domainOf(url);
			const s = score + bonus + proximity(index);
			if (s > (cand.byDomain.get(domain) ?? 0))
				cand.byDomain.set(domain, s);
			cand.urls.add(url);
			candidateAcc.set(key, cand);
			contributing.add(url);
			if (!nameHits.some((h) => h.key === key))
				nameHits.push({ name, key, index });
		}
		const nearestCandidate = (index: number): CandidateAcc | null => {
			let best: NameHit | null = null;
			for (const h of nameHits)
				if (!best || Math.abs(h.index - index) < Math.abs(best.index - index))
					best = h;
			if (!best || Math.abs(best.index - index) > 400) return null;
			return candidateAcc.get(best.key) ?? null;
		};

		// Street addresses first, so their "City, ST" tail isn't
		// double-counted as a separate location.
		interface AddrHit {
			display: string;
			key: string;
			city: string;
			state: string;
			index: number;
			end: number;
		}
		const addrHits: AddrHit[] = [];
		for (const m of Array.from(window.matchAll(ADDRESS_RE))) {
			const norm = normalizeAddress(
				`${m[1]} ${m[2]}`,
				m[3],
				m[4],
				m[5],
			);
			if (!norm) continue;
			addrHits.push({
				display: norm.display,
				key: norm.key,
				city: norm.city,
				state: STATE_ABBR[m[4].toLowerCase()] ?? m[4].toUpperCase(),
				index: m.index ?? 0,
				end: (m.index ?? 0) + m[0].length,
			});
		}
		for (const m of Array.from(window.matchAll(POBOX_RE))) {
			const norm = normalizeAddress(
				m[1].replace(/\s+/g, " "),
				m[2],
				m[3],
				m[4],
			);
			if (!norm) continue;
			addrHits.push({
				display: norm.display,
				key: norm.key,
				city: norm.city,
				state: STATE_ABBR[m[3].toLowerCase()] ?? m[3].toUpperCase(),
				index: m.index ?? 0,
				end: (m.index ?? 0) + m[0].length,
			});
		}
		for (const hit of addrHits) {
			let score = 4 + bonus + proximity(hit.index);
			if (acState) score += hit.state === acState ? 2 : -1;
			const cand = nearestCandidate(hit.index);
			addTo(
				cand ? cand.addresses : orphanAddresses,
				hit.key,
				hit.display,
				score,
				url,
			);
			contributing.add(url);
		}

		// Locations: "Kokomo, IN" / "in Kokomo, Indiana" near the
		// number, excluding carrier/HQ artifacts and address tails.
		interface LocHit {
			label: string;
			city: string;
			state: string;
			index: number;
		}
		const locHits: LocHit[] = [];
		for (const m of Array.from(
			window.matchAll(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}),\s*([A-Z]{2})\b/g),
		)) {
			if (!STATE_ABBRS.has(m[2])) continue;
			const city = m[1].trim();
			if (NOT_A_NAME.test(city) || city.split(" ").length > 3) continue;
			locHits.push({
				label: `${city}, ${m[2]}`,
				city: city.toLowerCase(),
				state: m[2],
				index: m.index ?? 0,
			});
		}
		for (const m of Array.from(
			window.matchAll(
				/\bin\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}),\s*(Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming)\b/g,
			),
		)) {
			locHits.push({
				label: `${m[1].trim()}, ${STATE_ABBR[m[2].toLowerCase()]}`,
				city: m[1].trim().toLowerCase(),
				state: STATE_ABBR[m[2].toLowerCase()],
				index: m.index ?? 0,
			});
		}
		for (const hit of locHits) {
			// Tail of a street address in this window: the address
			// itself already carries that city/state.
			if (addrHits.some((a) => hit.index >= a.index && hit.index <= a.end))
				continue;
			const context = window
				.slice(Math.max(0, hit.index - 90), hit.index)
				.toLowerCase();
			// Carrier/provider/headquarters city is not the owner's.
			if (/\b(carrier|provider|network|headquarters|based in|hq)\b/.test(context))
				continue;
			if (
				windowCarrier &&
				windowCarrier.toLowerCase().startsWith(hit.city)
			)
				continue;
			let score = 3 + bonus + proximity(hit.index);
			if (acState) score += hit.state === acState ? 2 : -1;
			const cand = nearestCandidate(hit.index);
			addTo(
				cand ? cand.locations : orphanLocations,
				hit.label.toLowerCase(),
				hit.label,
				score,
				url,
			);
			contributing.add(url);
		}
	};

	const considerText = (text: string, url: string, isTitle = false) => {
		targetRe.lastIndex = 0;
		const hits = Array.from(text.matchAll(targetRe));
		if (hits.length === 0) {
			// Snippet about the number without printing it (title had
			// it, body names the owner): still evidence, whole text.
			if (!isTitle && text.length <= 1200)
				considerWindow(text, url, isTitle, Math.floor(text.length / 2));
			return;
		}
		for (const hit of hits.slice(0, 6)) {
			const idx = hit.index ?? 0;
			const start = Math.max(0, idx - 400);
			considerWindow(
				text.slice(start, idx + 400),
				url,
				isTitle,
				idx - start,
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
	const indexes = (urls: Set<string>) =>
		Array.from(urls)
			.map((u) => indexByUrl.get(u))
			.filter((i): i is number => i !== undefined);
	const toLocations = (map: Map<string, Acc>): LocationCandidate[] =>
		sortAcc(map)
			.slice(0, 3)
			.map((a) => ({
				label: a.label,
				score: total(a),
				sourceIndexes: indexes(a.urls),
			}));
	const toAddresses = (map: Map<string, Acc>): AddressCandidate[] =>
		sortAcc(map)
			.slice(0, 3)
			.map((a) => ({
				address: a.label,
				score: total(a),
				sourceIndexes: indexes(a.urls),
			}));

	const candScore = (c: CandidateAcc) => {
		let s = Array.from(c.byDomain.values()).reduce((x, y) => x + y, 0);
		// A tied location/address in the area code's state is a
		// small consistency bonus when corroboration ties.
		if (acState) {
			const states = new Set<string>();
			for (const l of Array.from(c.locations.values()))
				states.add(l.label.split(", ").pop() ?? "");
			for (const a of Array.from(c.addresses.values())) {
				const m = a.label.match(/,\s*([A-Z]{2})(?:\s+\d{5})?$/);
				if (m) states.add(m[1]);
			}
			if (states.has(acState)) s += 2;
		}
		return s;
	};
	const candidates: ReverseCandidate[] = Array.from(candidateAcc.values())
		.sort(
			(a, b) =>
				candScore(b) - candScore(a) || b.byDomain.size - a.byDomain.size,
		)
		.slice(0, 4)
		.map((c) => ({
			name: c.name,
			score: candScore(c),
			domains: c.byDomain.size,
			locations: toLocations(c.locations),
			addresses: toAddresses(c.addresses),
			sourceIndexes: indexes(c.urls),
		}));

	// Orphan locations/addresses (tied to no name) are only shown
	// when there is no owner at all — and only if they don't
	// conflict with each other. With owners present they're
	// dropped rather than paired with the wrong record.
	let locations: LocationCandidate[] = [];
	let addresses: AddressCandidate[] = [];
	if (candidates.length === 0) {
		const orphanStates = new Set<string>();
		for (const l of Array.from(orphanLocations.values()))
			orphanStates.add(l.label.split(", ").pop() ?? "");
		for (const a of Array.from(orphanAddresses.values())) {
			const m = a.label.match(/,\s*([A-Z]{2})(?:\s+\d{5})?$/);
			if (m) orphanStates.add(m[1]);
		}
		if (orphanStates.size <= 1) {
			locations = toLocations(orphanLocations);
			addresses = toAddresses(orphanAddresses);
		}
	} else {
		locations = candidates[0].locations;
		addresses = candidates[0].addresses;
	}

	// Clarification trigger (Justin, 2027-01-01): multiple
	// plausible records, or one record with conflicting
	// locations/addresses of comparable strength, and no clear
	// winner — ask, don't dump. A strongly corroborated leader
	// answers directly.
	const candidateStates = (c: ReverseCandidate) => {
		const states = new Set<string>();
		for (const l of c.locations) states.add(l.label.split(", ").pop() ?? "");
		for (const a of c.addresses) {
			const m = a.address.match(/,\s*([A-Z]{2})(?:\s+\d{5})?$/);
			if (m) states.add(m[1]);
		}
		return states;
	};
	let needsClarification = false;
	if (candidates.length >= 2) {
		const [top, second] = candidates;
		const strongTop =
			top.domains >= 2 &&
			top.score >= second.score * 1.8 &&
			top.score - second.score >= 6 &&
			second.domains < 2;
		needsClarification = !strongTop;
	} else if (candidates.length === 1) {
		const c = candidates[0];
		const states = candidateStates(c);
		if (states.size >= 2 && c.addresses.length >= 2) {
			const [a, b] = c.addresses;
			needsClarification = b.score >= a.score * 0.6;
		}
	}

	// Clarification reply resolution: pick the candidate the
	// reply points at (option number, name, or city/state).
	let selectedIndex: number | null = null;
	let uncertain = false;
	if (rq.clarification && candidates.length) {
		const reply = rq.clarification.trim();
		const lower = reply.toLowerCase().replace(/[?.!]+$/g, "");
		if (/^(i )?(don'?t know|not sure|no idea|unsure|idk)\b/.test(lower)) {
			selectedIndex = 0;
			uncertain = true;
		} else {
			const opt =
				lower.match(/^(?:option\s*)?([1-9])$/) ??
				lower.match(/^(?:the\s+)?(first|second|third|fourth)(?:\s+one)?$/);
			if (opt) {
				const idx = /^\d$/.test(opt[1])
					? Number(opt[1]) - 1
					: ["first", "second", "third", "fourth"].indexOf(opt[1]);
				if (candidates[idx]) selectedIndex = idx;
			}
			if (selectedIndex === null) {
				const words = lower
					.replace(/^the\s+/, "")
					.replace(/\s+one$/, "")
					.split(/\s+/)
					.filter((w) => w.length >= 3);
				const matches = candidates
					.map((c, i) => ({ c, i }))
					.filter(({ c }) => {
						const hay = [
							c.name.toLowerCase(),
							...c.locations.map((l) => l.label.toLowerCase()),
							...c.addresses.map((a) => a.address.toLowerCase()),
						].join(" ");
						return words.some((w) => hay.includes(w));
					});
				if (matches.length === 1) selectedIndex = matches[0].i;
				else if (matches.length > 1) {
					// Reply narrows it but not to one: ask again
					// among just those.
					selectedIndex = -1;
				} else selectedIndex = -1;
			}
		}
		if (selectedIndex !== null && selectedIndex >= 0)
			needsClarification = false;
	}

	return {
		...base,
		candidates,
		owners: candidates.map((c) => ({
			name: c.name,
			score: c.score,
			sourceIndexes: c.sourceIndexes,
		})),
		locations,
		addresses,
		carrier,
		lineType,
		spamReports,
		sources,
		needsClarification,
		selectedIndex,
		uncertain,
	};
}

/** Deterministic reverse-lookup answer. One coherent record
 * (Owner / Location / Address / Line from the same candidate),
 * a clarification question when records conflict, explicit
 * not-listed per section — never a deflection, never a sporadic
 * mix of different people's records. Citations [n] only with 2+
 * visible sources (house rule). */
export function reversePhoneAnswer(result: ReversePhoneResult): string {
	const cite = (indexes: number[]) =>
		result.sources.length >= 2 && indexes.length
			? " " + indexes.map((i) => `[${i + 1}]`).join("")
			: "";
	const checked = result.checked.join(", ");
	if (result.searchFailed)
		return `I couldn't reach the public directory sources to look up **${result.formatted}** just now. Try again in a moment and I'll dig through ${checked} and general web records for who it's listed to.`;

	const lineBits = [
		result.lineType ? `${result.lineType} line` : null,
		result.carrier ? `carrier listed as ${result.carrier}` : null,
		result.spamReports,
	].filter(Boolean);
	const lineSection = lineBits.length
		? `**Line:** ${lineBits.join("; ")}.`
		: null;

	const candidateLine = (c: ReverseCandidate, i: number) => {
		const place =
			c.locations[0]?.label ??
			(c.addresses[0]
				? c.addresses[0].address.split(", ").slice(1).join(", ").replace(/\s+\d{5}$/, "")
				: null);
		const corr =
			c.domains >= 2
				? `listed in ${c.domains} directories`
				: "listed in 1 directory";
		let line = `${i + 1}. **${c.name}**`;
		if (place) line += ` — ${place}`;
		if (c.addresses[0]) line += ` — ${c.addresses[0].address}`;
		line += ` (${corr})${cite(c.sourceIndexes)}`;
		return line;
	};

	// Conflicting records: grouped options + a clarification
	// question, per Justin's direction. The reply resolves it
	// through conversation context.
	if (result.needsClarification && result.candidates.length) {
		const options =
			result.candidates.length >= 2
				? result.candidates.map(candidateLine).join("\n")
				: result.candidates[0].addresses
						.map(
							(a, i) =>
								`${i + 1}. **${result.candidates[0].name}** — ${a.address}${cite(a.sourceIndexes)}`,
						)
						.join("\n");
		const sections: string[] = [];
		if (result.clarificationReply && result.selectedIndex === -1)
			sections.push(
				`That didn't match one of the listings I found for **${result.formatted}**, so here they are again:`,
			);
		sections.push(
			`I found a few different listings for **${result.formatted}**, and they don't line up with each other — the number may have been reassigned, or some listings are outdated — so I don't want to mix them together:\n\n${options}`,
		);
		if (lineSection) sections.push(lineSection);
		sections.push(
			`Which one matches? Reply with the number, a name, or a city — or tell me who called or what they said and I'll narrow it down.`,
		);
		return sections.join("\n\n");
	}

	const sections: string[] = [];
	const selected =
		result.selectedIndex !== null && result.selectedIndex >= 0
			? result.candidates[result.selectedIndex]
			: result.candidates[0];

	if (!selected) {
		sections.push(
			`**Owner:** No publicly listed owner for **${result.formatted}** turned up. ` +
				`I checked ${checked} and general web records for that exact number.`,
		);
		if (result.locations.length)
			sections.push(
				`**Location:** **${result.locations[0].label}**${cite(result.locations[0].sourceIndexes)}`,
			);
		else
			sections.push(
				`**Location:** No publicly listed location for ${result.formatted} in the directories checked.`,
			);
		if (result.addresses.length)
			sections.push(
				`**Address:** **${result.addresses[0].address}**${cite(result.addresses[0].sourceIndexes)}`,
			);
		else
			sections.push(
				`**Address:** No publicly listed street address for ${result.formatted} in the directories checked (${checked}).`,
			);
		if (lineSection) sections.push(lineSection);
		sections.push(
			`Numbers that aren't in public directories are usually unlisted cell/VoIP lines or recently reassigned. If it called or texted you, tell me what it said and I can help judge whether it's spam.`,
		);
		return sections.join("\n\n");
	}

	if (result.uncertain)
		sections.push(
			`No problem — here's the best-supported listing for **${result.formatted}**, but the records conflict, so treat it as a maybe:`,
		);
	const corroboration =
		selected.domains >= 2
			? `publicly listed to that name across ${selected.domains} directories`
			: `publicly listed to that name in directory records`;
	let ownerText = `**Owner:** **${selected.name}** — ${result.formatted} is ${corroboration}.${cite(selected.sourceIndexes)}`;
	const alternates = result.candidates.filter((c) => c !== selected);
	if (alternates.length && !result.uncertain) {
		ownerText += `\n\nOther names in public records for this number (listings can be outdated or reassigned):`;
		for (const o of alternates)
			ownerText += `\n- ${o.name}${cite(o.sourceIndexes)}`;
	}
	sections.push(ownerText);

	// Location/address come from the SAME candidate's record.
	const loc =
		selected.locations[0] ??
		(selected.addresses[0]
			? {
					label: selected.addresses[0].address
						.split(", ")
						.slice(1)
						.join(", ")
						.replace(/\s+\d{5}$/, ""),
					sourceIndexes: selected.addresses[0].sourceIndexes,
				}
			: null);
	if (loc)
		sections.push(`**Location:** **${loc.label}**${cite(loc.sourceIndexes)}`);
	else
		sections.push(
			`**Location:** No publicly listed location for ${result.formatted} in the directories checked.`,
		);

	if (selected.addresses.length) {
		const [best, ...rest] = selected.addresses;
		let text = `**Address:** **${best.address}**${cite(best.sourceIndexes)}`;
		if (rest.length) {
			text += `\n\nOther addresses in public records for ${selected.name}:`;
			for (const a of rest) text += `\n- ${a.address}${cite(a.sourceIndexes)}`;
		}
		sections.push(text);
	} else {
		sections.push(
			`**Address:** No publicly listed street address for ${result.formatted} in the directories checked (${checked}).`,
		);
	}

	if (lineSection) sections.push(lineSection);
	return sections.join("\n\n");
}
