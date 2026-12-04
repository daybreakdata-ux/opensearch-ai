// Currency intent detection (Justin's 2026-12-04 request, intent router
// part 2): pure pattern matching, no model call, no network — so a
// currency question routes to Frankfurter instantly and a non-currency
// question never does. This file has no imports on purpose: the
// patterns are testable in isolation (see currency-intent.test.ts, run
// before every publish that touches them).
//
// A query routes to currency only when it names TWO currencies (a
// conversion: "100 dollars to euros", "USD/EUR") or ONE currency plus
// "exchange rate" / "conversion" (a rate lookup: "euro exchange rate"
// -> EUR/USD, amount 1). A single currency word on its own ("dollar
// store", "pound cake", "real estate") never routes — that
// two-currency requirement is what keeps common words like "pound",
// "real", "won" and "yen" from hijacking ordinary searches.
//
// Fiat only: Frankfurter v2 does list a few crypto coins (BTC, ETH),
// but coverage is thin (a BTC quote came back a day stale), so crypto
// stays out of this router and falls through to normal search.

export interface ParsedCurrencyQuery {
	amount: number;
	from: string; // ISO code, e.g. "USD"
	to: string; // ISO code, e.g. "EUR"
}

interface CurrencyDef {
	code: string;
	/** Display name, e.g. "US Dollar". */
	name: string;
	/** Matchable names, lowercase. Longest first wins at match time. */
	names: string[];
	/** Distinctive currency sign, e.g. "$". Ambiguous bare letters
	 * (R, kr, RM) are deliberately NOT symbols — they'd match
	 * ordinary words. */
	symbol?: string;
}

const CURRENCIES: CurrencyDef[] = [
	{ code: "USD", name: "US Dollar", names: ["us dollar", "us dollars", "american dollar", "american dollars", "dollar", "dollars", "buck", "bucks"], symbol: "$" },
	{ code: "EUR", name: "Euro", names: ["euro", "euros"], symbol: "€" },
	{ code: "GBP", name: "British Pound", names: ["british pound", "british pounds", "pound sterling", "sterling", "pound", "pounds"], symbol: "£" },
	{ code: "JPY", name: "Japanese Yen", names: ["japanese yen", "yen"], symbol: "¥" },
	{ code: "CAD", name: "Canadian Dollar", names: ["canadian dollar", "canadian dollars", "loonie", "loonies"] },
	{ code: "AUD", name: "Australian Dollar", names: ["australian dollar", "australian dollars", "aussie dollar", "aussie dollars"] },
	{ code: "CHF", name: "Swiss Franc", names: ["swiss franc", "swiss francs", "franc", "francs"] },
	{ code: "CNY", name: "Chinese Yuan", names: ["chinese yuan", "renminbi", "rmb", "yuan"] },
	{ code: "INR", name: "Indian Rupee", names: ["indian rupee", "indian rupees", "rupee", "rupees"], symbol: "₹" },
	{ code: "MXN", name: "Mexican Peso", names: ["mexican peso", "mexican pesos", "peso", "pesos"] },
	{ code: "BRL", name: "Brazilian Real", names: ["brazilian real", "brazilian reals", "real", "reais"], symbol: "R$" },
	{ code: "KRW", name: "South Korean Won", names: ["south korean won", "korean won", "won"], symbol: "₩" },
	{ code: "SGD", name: "Singapore Dollar", names: ["singapore dollar", "singapore dollars"] },
	{ code: "HKD", name: "Hong Kong Dollar", names: ["hong kong dollar", "hong kong dollars"] },
	{ code: "NZD", name: "New Zealand Dollar", names: ["new zealand dollar", "new zealand dollars", "kiwi dollar", "kiwi dollars"] },
	{ code: "SEK", name: "Swedish Krona", names: ["swedish krona", "swedish kronor", "krona", "kronor"] },
	{ code: "NOK", name: "Norwegian Krone", names: ["norwegian krone", "norwegian kroner"] },
	{ code: "DKK", name: "Danish Krone", names: ["danish krone", "danish kroner", "krone", "kroner"] },
	{ code: "PLN", name: "Polish Zloty", names: ["polish zloty", "polish zlotys", "zloty", "zlotys"], symbol: "zł" },
	{ code: "CZK", name: "Czech Koruna", names: ["czech koruna", "czech korunas", "koruna", "korunas"] },
	{ code: "HUF", name: "Hungarian Forint", names: ["hungarian forint", "hungarian forints", "forint", "forints"] },
	{ code: "ILS", name: "Israeli Shekel", names: ["israeli shekel", "israeli shekels", "shekel", "shekels", "nis"], symbol: "₪" },
	{ code: "ZAR", name: "South African Rand", names: ["south african rand", "south african rands", "rand", "rands"] },
	{ code: "TRY", name: "Turkish Lira", names: ["turkish lira", "turkish liras", "lira", "liras"], symbol: "₺" },
	{ code: "RUB", name: "Russian Ruble", names: ["russian ruble", "russian rubles", "ruble", "rubles"], symbol: "₽" },
	{ code: "THB", name: "Thai Baht", names: ["thai baht", "baht"], symbol: "฿" },
	{ code: "MYR", name: "Malaysian Ringgit", names: ["malaysian ringgit", "ringgit"] },
	{ code: "IDR", name: "Indonesian Rupiah", names: ["indonesian rupiah", "rupiah"] },
	{ code: "PHP", name: "Philippine Peso", names: ["philippine peso", "philippine pesos"], symbol: "₱" },
	{ code: "VND", name: "Vietnamese Dong", names: ["vietnamese dong", "dong"], symbol: "₫" },
	{ code: "AED", name: "UAE Dirham", names: ["uae dirham", "uae dirhams", "emirati dirham", "emirati dirhams", "dirham", "dirhams"] },
	{ code: "SAR", name: "Saudi Riyal", names: ["saudi riyal", "saudi riyals", "riyal", "riyals"] },
	{ code: "QAR", name: "Qatari Riyal", names: ["qatari riyal", "qatari riyals"] },
	{ code: "KWD", name: "Kuwaiti Dinar", names: ["kuwaiti dinar", "kuwaiti dinars", "dinar", "dinars"] },
	{ code: "EGP", name: "Egyptian Pound", names: ["egyptian pound", "egyptian pounds"] },
	{ code: "NGN", name: "Nigerian Naira", names: ["nigerian naira", "naira"], symbol: "₦" },
	{ code: "KES", name: "Kenyan Shilling", names: ["kenyan shilling", "kenyan shillings", "shilling", "shillings"] },
	{ code: "UAH", name: "Ukrainian Hryvnia", names: ["ukrainian hryvnia", "ukrainian hryvnias", "hryvnia", "hryvnias"], symbol: "₴" },
	{ code: "RON", name: "Romanian Leu", names: ["romanian leu", "romanian lei", "leu", "lei"] },
	{ code: "BGN", name: "Bulgarian Lev", names: ["bulgarian lev", "bulgarian leva", "lev", "leva"] },
];

/** Display name for a code ("USD" -> "US Dollar"). Unknown codes
 * come back as the code itself. */
export function currencyName(code: string): string {
	const def = CURRENCIES.find((c) => c.code === code.toUpperCase());
	return def?.name ?? code.toUpperCase();
}

/** Distinctive symbol for a code ("USD" -> "$"), or null when the
 * currency has no safe symbol (the card falls back to the code). */
export function currencySymbol(code: string): string | null {
	const def = CURRENCIES.find((c) => c.code === code.toUpperCase());
	return def?.symbol ?? null;
}

/** True when Frankfurter v2 covers this code (i.e. it is in the
 * table above). The route only ever calls Frankfurter with codes
 * from this table, so a bad code can never reach the API. */
export function isKnownCurrency(code: string): boolean {
	return CURRENCIES.some((c) => c.code === code.toUpperCase());
}

function escapeRegExp(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Collect every match of a global regex. (String.matchAll would do
// this too, but iterating its result needs --downlevelIteration or
// target es2015+, which this project's tsconfig doesn't set — the
// Next build type-check fails on it. exec() in a loop works
// everywhere. The regex's lastIndex is reset first because these
// are module-level shared regexes.)
function allMatches(re: RegExp, text: string): RegExpExecArray[] {
	re.lastIndex = 0;
	const out: RegExpExecArray[] = [];
	let m: RegExpExecArray | null;
	while ((m = re.exec(text)) !== null) {
		out.push(m);
		if (m[0].length === 0) re.lastIndex++;
	}
	return out;
}

// One regex for every matchable name and 3-letter code, longest
// first so "canadian dollar" wins over "dollar" and "philippine
// peso" over "peso". Word boundaries keep "usd" out of "usda" and
// "euro" out of "eurovision".
const NAME_ENTRIES: { text: string; code: string }[] = [];
for (const c of CURRENCIES) {
	for (const name of c.names) NAME_ENTRIES.push({ text: name, code: c.code });
	NAME_ENTRIES.push({ text: c.code.toLowerCase(), code: c.code });
}
NAME_ENTRIES.sort((a, b) => b.text.length - a.text.length);
const NAME_BY_TEXT = new Map(NAME_ENTRIES.map((e) => [e.text, e.code]));
const NAME_RE = new RegExp(
	`\\b(${NAME_ENTRIES.map((e) => escapeRegExp(e.text)).join("|")})\\b`,
	"g",
);

// Symbols, longest first so "R$" wins over "$" in "R$100". The "¥"
// sign is shared by yen and yuan — it maps to JPY; yuan is reached
// by name ("yuan", "CNY") instead.
const SYMBOL_ENTRIES: { text: string; code: string }[] = [];
for (const c of CURRENCIES) {
	if (c.symbol) SYMBOL_ENTRIES.push({ text: c.symbol, code: c.code });
}
SYMBOL_ENTRIES.sort((a, b) => b.text.length - a.text.length);
const SYMBOL_BY_TEXT = new Map(SYMBOL_ENTRIES.map((e) => [e.text, e.code]));
const SYMBOL_RE = new RegExp(
	`(${SYMBOL_ENTRIES.map((e) => escapeRegExp(e.text)).join("|")})`,
	"g",
);

// A number with optional commas/decimals and an optional k/m
// suffix ("100", "1,000", "2.5", "100k", "2.5m").
const NUMBER_RE = /([\d,]+(?:\.\d+)?)\s*([km])?\b/gi;

function parseAmount(num: string, suffix: string | undefined): number | null {
	const n = Number(num.replace(/,/g, ""));
	if (!Number.isFinite(n) || n <= 0) return null;
	const mult = suffix?.toLowerCase() === "k" ? 1e3 : suffix?.toLowerCase() === "m" ? 1e6 : 1;
	const amount = n * mult;
	if (!Number.isFinite(amount) || amount > 1e12) return null;
	return amount;
}

// This only LOOKS like a currency question: a store, a dish, a
// team, a singer, or an idiom that happens to contain a currency
// word. Any match here vetoes the currency route even when two
// currency words are present ("real estate prices in dollars" is
// about houses, not a BRL/USD conversion).
const CURRENCY_EXCLUSIONS: RegExp[] = [
	/\breal estate\b/i,
	/\breal madrid\b/i,
	/\bfor real\b/i,
	/\bpound cake\b/i,
	/\bpeso pluma\b/i,
	/\bdollar (store|tree|general)\b/i,
	/\bfamily dollar\b/i,
	/\beuro (truck|vision)\b/i,
	/\beurovision\b/i,
	/\bdollar bill\b/i,
	/\bdollar coin\b/i,
];

interface Mention {
	code: string;
	/** Character offset of the mention in the lowercased query. */
	index: number;
	/** Character offset just past the mention. */
	end: number;
}

/** Parse a currency conversion out of a query, or null when the
 * query isn't one. The amount is the number directly before a
 * currency mention ("100 dollars") or attached to a symbol
 * ("$100"); with no number the amount is 1 ("USD to EUR", "euro
 * exchange rate"). When an amount is present, the currency nearest
 * it is the FROM currency ("how many euros is 100 dollars" ->
 * USD/EUR); otherwise FROM is the first currency mentioned. */
export function parseCurrencyQuery(query: string): ParsedCurrencyQuery | null {
	const q = (query ?? "").toLowerCase().trim();
	if (!q) return null;
	if (CURRENCY_EXCLUSIONS.some((re) => re.test(q))) return null;

	// All currency mentions (names/codes + symbols), by position.
	const mentions: Mention[] = [];
	for (const m of allMatches(NAME_RE, q)) {
		const text = (m[1] ?? "").toLowerCase();
		const code = NAME_BY_TEXT.get(text);
		if (code && typeof m.index === "number") {
			mentions.push({ code, index: m.index, end: m.index + m[0].length });
		}
	}
	// Symbol mentions, with an amount when one is attached ("$100").
	// A symbol that overlaps a name mention (it can't — names are
	// letters, symbols aren't) is a separate mention.
	let symbolAmount: { code: string; amount: number } | null = null;
	for (const m of allMatches(SYMBOL_RE, q)) {
		const text = m[1] ?? "";
		const code = SYMBOL_BY_TEXT.get(text);
		if (!code || typeof m.index !== "number") continue;
		const end = m.index + m[0].length;
		mentions.push({ code, index: m.index, end });
		// Amount attached to the symbol ("$100", "€50"): the number
		// right after it, allowing a space ("$ 100").
		const rest = q.slice(end);
		const numMatch = /^\s*([\d,]+(?:\.\d+)?)\s*([km])?\b/.exec(rest);
		if (numMatch) {
			const amount = parseAmount(numMatch[1], numMatch[2]);
			if (amount !== null && !symbolAmount) {
				symbolAmount = { code, amount };
			}
		}
	}
	mentions.sort((a, b) => a.index - b.index);

	// Distinct currencies, in order of first mention.
	const distinct: Mention[] = [];
	for (const m of mentions) {
		if (!distinct.some((d) => d.code === m.code)) distinct.push(m);
	}

	// The amount: a number ending just before a currency mention
	// ("100 dollars", "100 USD") — at most a space between them. A
	// number elsewhere ("in 2024") is not an amount, so a year or a
	// stray count never becomes the conversion amount. Remember
	// which mention the amount sits next to: that currency is FROM
	// ("how many euros is 100 dollars" -> USD/EUR, not EUR/USD).
	let amount: number | null = symbolAmount?.amount ?? null;
	let amountMention: Mention | null = null;
	if (amount === null) {
		for (const m of allMatches(NUMBER_RE, q)) {
			if (typeof m.index !== "number") continue;
			const numEnd = m.index + m[0].length;
			const near = mentions.find(
				(mn) => mn.index - numEnd >= 0 && mn.index - numEnd <= 3,
			);
			if (near) {
				const parsed = parseAmount(m[1], m[2]);
				if (parsed !== null) {
					amount = parsed;
					amountMention = near;
					break;
				}
			}
		}
	} else if (symbolAmount) {
		amountMention =
			mentions.find((mn) => mn.code === symbolAmount.code) ?? null;
	}

	if (distinct.length >= 2) {
		let from: Mention;
		let to: Mention;
		if (amount !== null && symbolAmount) {
			// The amount came from a symbol ("$100 to euros"): that
			// currency is FROM, the other mention is TO.
			from = distinct.find((d) => d.code === symbolAmount.code) ?? distinct[0];
			to = distinct.find((d) => d.code !== from.code) ?? distinct[1];
		} else if (amount !== null) {
			// The amount is attached to a name ("100 dollars to
			// euros", "how many euros is 100 dollars"): the currency
			// nearest the amount is FROM.
			from = amountMention ?? distinct[0];
			to = distinct.find((d) => d.code !== from.code) ?? distinct[1];
		} else {
			from = distinct[0];
			to = distinct[1];
		}
		if (from.code === to.code) return null;
		return { amount: amount ?? 1, from: from.code, to: to.code };
	}

	if (distinct.length === 1) {
		// One currency plus "exchange rate" / "conversion" is a rate
		// lookup ("euro exchange rate"). The other side defaults to
		// USD — or EUR when the currency named IS USD, since a US
		// user asking about "the dollar exchange rate" almost always
		// means against the euro.
		if (/\bexchange rate\b/i.test(q) || /\bconversion\b/i.test(q)) {
			const only = distinct[0];
			const to = only.code === "USD" ? "EUR" : "USD";
			return { amount: 1, from: only.code, to };
		}
		return null;
	}

	return null;
}

/** True when the query is a currency conversion or rate lookup and
 * should route to the Frankfurter currency card instead of the
 * normal Tavily + Gemini search. */
export function isCurrencyQuery(query: string): boolean {
	return parseCurrencyQuery(query) !== null;
}
