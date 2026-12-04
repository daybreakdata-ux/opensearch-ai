// Validation for lib/currency-intent.ts — run before every publish
// that touches the currency router:
//   npx ts-node --compiler-options '{"module":"commonjs"}' lib/currency-intent.test.ts
// (or: npx tsx lib/currency-intent.test.ts if tsx is available).
// Exit code 0 = every case passed; non-zero lists the failures.
// This is a standalone check, not part of the app bundle — it is
// never imported by any page or route.
import { parseCurrencyQuery } from "./currency-intent";

type Expected = { amount: number; from: string; to: string } | null;

// [query, expected] — expected null means "falls through to normal search".
const CASES: [string, Expected][] = [
	// Conversions — amount + two currencies.
	["100 dollars to euros", { amount: 100, from: "USD", to: "EUR" }],
	["convert 50 dollars to euros", { amount: 50, from: "USD", to: "EUR" }],
	["how much is 100 dollars in euros", { amount: 100, from: "USD", to: "EUR" }],
	["what is 100 dollars worth in euros", { amount: 100, from: "USD", to: "EUR" }],
	["100 USD to EUR", { amount: 100, from: "USD", to: "EUR" }],
	["100 USD in EUR", { amount: 100, from: "USD", to: "EUR" }],
	["what is 25 GBP in USD", { amount: 25, from: "GBP", to: "USD" }],
	["how many euros is 100 dollars", { amount: 100, from: "USD", to: "EUR" }],
	["100 yen to dollars", { amount: 100, from: "JPY", to: "USD" }],
	["1000 yen in euros", { amount: 1000, from: "JPY", to: "EUR" }],
	["100 pounds to dollars", { amount: 100, from: "GBP", to: "USD" }],
	["convert 1000 pesos to dollars", { amount: 1000, from: "MXN", to: "USD" }],
	["1,000 dollars to euros", { amount: 1000, from: "USD", to: "EUR" }],
	["100k USD to EUR", { amount: 100000, from: "USD", to: "EUR" }],
	["2.5m yen to dollars", { amount: 2500000, from: "JPY", to: "USD" }],
	["100 Canadian dollars to euros", { amount: 100, from: "CAD", to: "EUR" }],
	["50 Australian dollars in USD", { amount: 50, from: "AUD", to: "USD" }],
	["100 Swiss francs to dollars", { amount: 100, from: "CHF", to: "USD" }],
	["10 yuan to dollars", { amount: 10, from: "CNY", to: "USD" }],
	["500 rupees to dollars", { amount: 500, from: "INR", to: "USD" }],
	["100 reais to dollars", { amount: 100, from: "BRL", to: "USD" }],
	["1000 won to dollars", { amount: 1000, from: "KRW", to: "USD" }],
	["100 riyals to dollars", { amount: 100, from: "SAR", to: "USD" }],
	["100 dirhams to dollars", { amount: 100, from: "AED", to: "USD" }],
	["100 lira to dollars", { amount: 100, from: "TRY", to: "USD" }],
	["100 rubles to dollars", { amount: 100, from: "RUB", to: "USD" }],
	["100 baht to dollars", { amount: 100, from: "THB", to: "USD" }],
	["100 rand to dollars", { amount: 100, from: "ZAR", to: "USD" }],
	["100 zloty to dollars", { amount: 100, from: "PLN", to: "USD" }],
	["100 forint to dollars", { amount: 100, from: "HUF", to: "USD" }],
	["100 koruna to dollars", { amount: 100, from: "CZK", to: "USD" }],
	["50 bucks to euros", { amount: 50, from: "USD", to: "EUR" }],
	// A year or stray number must never become the amount.
	["100 dollars to euros in 2024", { amount: 100, from: "USD", to: "EUR" }],
	// Symbol attached to the amount.
	["$100 to euros", { amount: 100, from: "USD", to: "EUR" }],
	["€50 in dollars", { amount: 50, from: "EUR", to: "USD" }],
	["£25 to dollars", { amount: 25, from: "GBP", to: "USD" }],
	["¥1000 to dollars", { amount: 1000, from: "JPY", to: "USD" }],
	["₹500 to dollars", { amount: 500, from: "INR", to: "USD" }],
	["how much is $50 in euros", { amount: 50, from: "USD", to: "EUR" }],
	// No amount — rate lookup, amount defaults to 1.
	["USD to EUR", { amount: 1, from: "USD", to: "EUR" }],
	["usd/eur", { amount: 1, from: "USD", to: "EUR" }],
	["EUR/USD", { amount: 1, from: "EUR", to: "USD" }],
	["USD EUR", { amount: 1, from: "USD", to: "EUR" }],
	["euro dollar", { amount: 1, from: "EUR", to: "USD" }],
	["convert euros to dollars", { amount: 1, from: "EUR", to: "USD" }],
	["dollar to euro exchange rate", { amount: 1, from: "USD", to: "EUR" }],
	// One currency + "exchange rate" / "conversion" — defaults to USD
	// (or EUR when the currency named is USD).
	["euro exchange rate", { amount: 1, from: "EUR", to: "USD" }],
	["what's the exchange rate for the euro", { amount: 1, from: "EUR", to: "USD" }],
	["dollar exchange rate", { amount: 1, from: "USD", to: "EUR" }],
	["yen exchange rate", { amount: 1, from: "JPY", to: "USD" }],

	// NOT currency — must fall through to normal search.
	["dollar store near me", null],
	["dollar tree hours", null],
	["family dollar", null],
	["dollar general near me", null],
	["pound cake recipe", null],
	["real estate prices in dollars", null],
	["real madrid vs barcelona", null],
	["peso pluma songs", null],
	["euro truck simulator", null],
	["eurovision song contest", null],
	["who won the game", null],
	["I yen for pizza", null],
	["100 dollars", null],
	["what is a dollar", null],
	["how much is 100 dollars", null],
	["dollar bill", null],
	["dollar coin", null],
	["pound sterling", null],
	["exchange rate", null],
	["what is the exchange rate", null],
	["100 pounds to kilograms", null],
	["snow blower", null],
	["for real", null],
	["100 dollars to dollars", null],
	["USD to USD", null],
	["how much does a euro cost", null],
	["what time is it in Tokyo", null],
	["best pizza in Kokomo", null],
];

let failures = 0;
for (const [query, expected] of CASES) {
	const got = parseCurrencyQuery(query);
	const ok =
		(expected === null && got === null) ||
		(expected !== null &&
			got !== null &&
			got.amount === expected.amount &&
			got.from === expected.from &&
			got.to === expected.to);
	if (!ok) {
		failures++;
		console.log(
			`FAIL "${query}"\n  expected: ${JSON.stringify(expected)}\n  got:      ${JSON.stringify(got)}`,
		);
	}
}
console.log(
	`${CASES.length - failures}/${CASES.length} currency-intent cases passed.`,
);
if (failures > 0) throw new Error(`${failures} currency-intent case(s) failed`);
