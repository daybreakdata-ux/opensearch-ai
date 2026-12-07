// Shopping intent detection (Justin's 2026-12-06 request, intent router
// part 4): pure pattern matching, no model call, no network — so a
// shopping question routes to SerpApi instantly and a non-shopping
// question never does. This file has no imports on purpose: the
// patterns are testable in isolation (see shopping-intent.test.ts, run
// before every publish that touches them).
//
// A query routes to shopping only when it has a clear buy signal
// ("buy", "price", "cheapest", "for sale", "under $50") OR it names
// a store (Walmart, Target, Amazon, ...) alongside a product
// ("Lego sets at Walmart", "iPhone at Best Buy"). A bare product
// noun ("Lego sets") or a store on its own ("Walmart") never routes
// — that keeps ordinary searches from being hijacked. Store-info
// questions ("Walmart hours", "Target near me", "Amazon Prime") are
// vetoed outright so they reach the store card / normal search
// instead. Grocery runs ("grocery shopping", "buy groceries") are
// vetoed too — they're a grocery task, not a product search.

// Buy / price words. "order" is in here, but "in order to" is
// stripped from the query first (below) so "in order to build a
// Lego set" doesn't route.
const BUY_RE =
	/\b(buy|buying|purchase|purchasing|order|ordering|shop|shopping|price|prices|pricing|cost|costs|cheap|cheapest|deal|deals|discount|discounts|sale|sales|for sale|how much)\b/i;

// "under $50", "less than 100", "below $20", "up to $30".
const PRICE_AMT_RE = /\b(under|less than|below|up to)\s*\$?\s*\d/i;

// The big US retailers (general merchandise — grocery-only chains
// like Kroger and Aldi are deliberately left out so grocery runs
// don't route here). Global flag: used with String.match/replace,
// which don't depend on lastIndex.
const STORE_RE =
	/\b(walmart|target|amazon|best buy|home depot|lowe'?s|costco|meijer|sam'?s club|bj'?s|menards|kohl'?s|macy'?s|ebay|etsy|tractor supply|harbor freight|gamestop|newegg|wayfair|ikea|dick'?s|dollar tree|dollar general|family dollar|walgreens|cvs|rite aid)\b/gi;

// Vetoes the shopping route even when a buy/store signal is present:
// store info (belongs to the store card / normal search), grocery
// runs, garage/yard sales, sales-tax questions, and net-worth
// questions. Net worth is the 2026-12-06 Warren Buffett fix: "How
// much was Warren Buffett worth" contains "how much" (a BUY_RE
// signal), so it routed to the shopping card and showed eBay
// autograph listings instead of answering his net worth. A
// "worth" question is about a person's (or a thing's) value, not a
// product to buy — it belongs to normal search.
const SHOPPING_EXCLUSIONS: RegExp[] = [
	/\b(hours|hour|open|closed|close|near me|nearby|location|locations|address|phone|directions|jobs|career|careers|returns|return policy|red card|credit card|gift card|rewards|coupons|prime|membership)\b/i,
	/\b(grocery|groceries)\b/i,
	/\b(garage sale|yard sale)\b/i,
	/\bsales tax\b/i,
	/\bnet worth\b/i,
	/\bhow much (is|was|were)\b.*\bworth\b/i,
	/\bwhat(?:'s| is)\b.*\bworth\b/i,
];

// Currency words that veto the route ("how much does a euro cost"
// is a currency question, not shopping). Only unambiguous currency
// words are here — "dollar" and "pound" are left out on purpose:
// "dollar" shows up in "dollar store" and "pound" in weights
// ("buy a pound of coffee"), and "real" in "a real diamond". Those
// still route to shopping when they have a buy signal.
const CURRENCY_WORD_RE =
	/\b(euro|euros|yen|rupee|rupees|peso|pesos|franc|francs|lira|lire|baht|ringgit|rupiah|dirham|dirhams|riyal|riyals|dinar|dinars|naira|shilling|shillings|hryvnia|hryvnias|leu|lev|leva|zloty|zlotys|forint|forints|koruna|korunas|krone|kroner|krona|kronor)\b/i;

const STOPWORDS = new Set([
	"a",
	"an",
	"the",
	"at",
	"in",
	"on",
	"for",
	"to",
	"of",
	"and",
	"with",
	"from",
	"near",
	"me",
	"my",
	"is",
	"are",
	"by",
	"or",
]);

// True when the query, with any store name removed, still has a
// content word (3+ letters, not a stopword) — i.e. the query names
// a product alongside the store ("Lego sets at Walmart" -> "lego
// sets"). A store on its own ("Walmart") has no product term.
function hasProductTerm(query: string): boolean {
	const withoutStore = query.replace(STORE_RE, " ");
	const words = withoutStore
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter(Boolean);
	return words.some((w) => w.length >= 3 && !STOPWORDS.has(w));
}

/** True when the query is a shopping question and should route to
 * the SerpApi shopping card instead of the normal Tavily + Gemini
 * search. A bare product noun or a bare store name never routes. */
export function isShoppingQuery(query: string): boolean {
	const q = (query ?? "").trim();
	if (!q) return false;
	// "in order to" is not a buy — strip it before the buy test so
	// "in order to build a Lego set" doesn't route.
	const qNoOrder = q.replace(/\bin order to\b/gi, " ");
	// Vetoes first: store info, groceries, garage/yard sales,
	// sales tax, and currency questions never route here.
	if (SHOPPING_EXCLUSIONS.some((re) => re.test(q))) return false;
	if (CURRENCY_WORD_RE.test(q)) return false;
	// A buy/price signal is enough on its own.
	if (BUY_RE.test(qNoOrder)) return true;
	if (PRICE_AMT_RE.test(q)) return true;
	// Otherwise a store name plus a product term.
	const stores = q.match(STORE_RE);
	if (stores && stores.length > 0 && hasProductTerm(q)) return true;
	return false;
}

/** The store a query names, as a canonical key ("walmart",
 * "bestbuy", "target", ...), or null when it names none. Used by
 * the shopping fetch to pick a store's own SerpApi engine when one
 * exists (Walmart), so "Lego sets at Walmart" returns actual
 * Walmart listings instead of Google Shopping's mixed merchants. */
export function findStore(query: string): string | null {
	const q = (query ?? "").trim();
	if (!q) return null;
	const matches = q.match(STORE_RE);
	if (!matches || matches.length === 0) return null;
	const first = matches[0] ?? "";
	return first.toLowerCase().replace(/['\s]+/g, "");
}

/** The query with any store name (and the dangling "at"/"from"/"on"
 * before it) removed — the product part to send to a store's own
 * engine ("Lego sets at Walmart" -> "Lego sets"). */
export function stripStore(query: string): string {
	const withoutStore = (query ?? "").replace(STORE_RE, " ");
	return withoutStore
		.replace(/\b(at|from|on)\b/gi, " ")
		.replace(/\s+/g, " ")
		.trim();
}
