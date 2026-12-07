// Validation for lib/shopping-intent.ts — run before every publish
// that touches the shopping router:
//   npx ts-node --compiler-options '{"module":"commonjs"}' lib/shopping-intent.test.ts
// (or: npx tsx lib/shopping-intent.test.ts if tsx is available).
// Exit code 0 = every case passed; non-zero lists the failures.
// This is a standalone check, not part of the app bundle — it is
// never imported by any page or route.
import { isShoppingQuery, findStore, stripStore } from "./shopping-intent";

// [query, expected] — expected true means "routes to the shopping
// card", false means "falls through to normal search / store card".
const CASES: [string, boolean][] = [
	// Buy / price signals.
	["Lego sets at Walmart", true],
	["lego sets at walmart", true],
	["buy Lego sets", true],
	["buy lego sets at Walmart", true],
	["cheapest Lego sets", true],
	["Lego sets price", true],
	["Lego Star Wars set price", true],
	["iPhone 17 price", true],
	["Lego sets under $50", true],
	["Lego sets for sale", true],
	["where to buy Lego sets", true],
	["buy a pound of coffee", true],
	["wireless headphones cheap", true],
	["order Lego sets", true],
	["how much is a Lego set", true],
	["how much does a Lego set cost", true],
	["gaming laptop under $1000", true],
	["best deals on Lego", true],
	["Lego sets discount", true],
	["shop for Lego sets", true],
	["buy an iPhone", true],
	["cheapest iPhone 17", true],
	["Lego sets cost", true],
	// Store + product.
	["iPhone at Best Buy", true],
	["Nike shoes at Target", true],
	["Lego sets on Amazon", true],
	["Lego sets at Meijer", true],
	["Lego sets at Costco", true],
	// Must NOT route — informational, no buy/store signal.
	["Lego history", false],
	["Lego movie", false],
	["how to build Lego", false],
	["Lego sets", false],
	["wireless headphones", false],
	["best Lego sets", false],
	["Lego sets in 2024", false],
	["Lego sets $50", false],
	["best pizza in Kokomo", false],
	["what time is it", false],
	// Must NOT route — "in order to" is not a buy.
	["in order to build a Lego set", false],
	// Must NOT route — store info belongs to the store card.
	["Walmart hours", false],
	["Walmart near me", false],
	["Target near me", false],
	["Best Buy hours", false],
	["Walmart locations", false],
	["Walmart phone number", false],
	["Meijer hours", false],
	["Target red card", false],
	["Best Buy returns", false],
	["Amazon Prime", false],
	["Amazon Prime Video", false],
	// Must NOT route — a store on its own.
	["Walmart", false],
	["Target", false],
	// Must NOT route — grocery runs, garage/yard sales, sales tax.
	["grocery shopping", false],
	["buy groceries", false],
	["buy groceries at Walmart", false],
	["garage sale near me", false],
	["yard sale", false],
	["what is sales tax", false],
	// Must NOT route — currency questions.
	["how much does a euro cost", false],
	["how much does a yen cost", false],
	// Must NOT route — net-worth questions (2026-12-06 Warren
	// Buffett fix: "how much was Warren Buffett worth" routed to
	// shopping on the "how much" signal and showed eBay autograph
	// listings instead of his net worth).
	["How much was Warren Buffett worth", false],
	["how much is Warren Buffett worth", false],
	["how much is Elon Musk worth", false],
	["Warren Buffett net worth", false],
	["what is Warren Buffett worth", false],
	["what's Warren Buffett worth", false],
	["how much is a Lego set worth", false],
];

let failures = 0;
for (const [query, expected] of CASES) {
	const got = isShoppingQuery(query);
	if (got !== expected) {
		failures++;
		console.log(
			`FAIL "${query}"\n  expected: ${expected}\n  got:      ${got}`,
		);
	}
}
console.log(
	`${CASES.length - failures}/${CASES.length} shopping-intent cases passed.`,
);

// findStore / stripStore — the store a query names, and the product
// part left after removing it (for a store's own SerpApi engine).
const STORE_CASES: [string, string | null, string][] = [
	// [query, expected store key, expected product query]
	["Lego sets at Walmart", "walmart", "Lego sets"],
	["lego sets at walmart", "walmart", "lego sets"],
	["Walmart Lego sets", "walmart", "Lego sets"],
	["Lego sets from Walmart", "walmart", "Lego sets"],
	["iPhone at Best Buy", "bestbuy", "iPhone"],
	["Nike shoes at Target", "target", "Nike shoes"],
	["Lego sets on Amazon", "amazon", "Lego sets"],
	["Lego sets at Lowe's", "lowes", "Lego sets"],
	["Lego sets at Sam's Club", "samsclub", "Lego sets"],
	["Lego sets", null, "Lego sets"],
	["buy Lego sets", null, "buy Lego sets"],
	["Walmart", "walmart", ""],
];
let storeFailures = 0;
for (const [query, expectedStore, expectedProduct] of STORE_CASES) {
	const gotStore = findStore(query);
	const gotProduct = stripStore(query);
	if (gotStore !== expectedStore || gotProduct !== expectedProduct) {
		storeFailures++;
		console.log(
			`FAIL "${query}"\n  expected store: ${JSON.stringify(expectedStore)}, product: ${JSON.stringify(expectedProduct)}\n  got store:      ${JSON.stringify(gotStore)}, product: ${JSON.stringify(gotProduct)}`,
		);
	}
}
console.log(
	`${STORE_CASES.length - storeFailures}/${STORE_CASES.length} store cases passed.`,
);
failures += storeFailures;
if (failures > 0) throw new Error(`${failures} shopping-intent case(s) failed`);
