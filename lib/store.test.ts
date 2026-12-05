// Tests for the store-card extraction (lib/store.ts). Run with:
//   npx ts-node --compiler-options '{"module":"commonjs","target":"es2019"}' lib/store.test.ts
// (Same command as the currency/air-quality intent tests — the test
// throws on failure instead of process.exit because @types/node is
// absent.)
import { extractStore } from "./store";
import type { Result } from "@/app/types";

function makeResult(title: string, url: string, description: string, thumbnail?: string): Result {
	return {
		title,
		url,
		is_source_local: false,
		is_source_both: false,
		description,
		profile: { name: "", url, long_name: "", img: "" },
		language: "en",
		family_friendly: true,
		type: "search",
		subtype: "web",
		meta_url: { scheme: "https", netloc: "", hostname: "", favicon: "", path: "" },
		thumbnail: thumbnail ? { src: thumbnail, original: "", logo: false } : undefined,
	};
}

function check(name: string, cond: boolean, detail?: string) {
	if (!cond) throw new Error(`FAIL: ${name}${detail ? ` — ${detail}` : ""}`);
	console.log(`ok: ${name}`);
}

// The Meijer snippets, as Tavily would return them for
// "Meijer, Kokomo, Indiana, United States" (fields from Justin's
// 2026-12-04 screenshot: 2301 E Markland Ave, Kokomo, IN 46901;
// (765) 454-7800; 4.3 stars, 3.9K reviews; Open, closes 12 AM).
const meijerResults = [
	makeResult(
		"Meijer - Kokomo, IN",
		"https://www.meijer.com/stores/kokomo",
		"Meijer 4.3 ★ (3.9K) · Supermarket · Open · Closes 12 AM. Chain retailer featuring brand-name groceries plus apparel, electronics & more. 2301 E Markland Ave, Kokomo, IN 46901. (765) 454-7800. On-site parking · Bakery · Curbside pickup.",
		"https://example.com/meijer-storefront.jpg",
	),
	makeResult(
		"Meijer | Grocery, Electronics & More",
		"https://www.meijer.com/",
		"Shop Meijer for groceries, electronics, apparel and more. Find your local Meijer store.",
	),
	makeResult(
		"Meijer - Google Maps",
		"https://maps.google.com/?q=Meijer+Kokomo",
		"Meijer, 2301 E Markland Ave, Kokomo, IN 46901. Phone: (765) 454-7800.",
	),
];

const store = extractStore("Meijer", meijerResults, "Kokomo, Indiana, United States");
check("Meijer extracts a store", !!store);
check("Meijer name", store?.name === "Meijer", `got ${store?.name}`);
check("Meijer address", store?.address === "2301 E Markland Ave, Kokomo, IN 46901", `got ${store?.address}`);
check("Meijer phone", store?.phone === "(765) 454-7800", `got ${store?.phone}`);
check("Meijer hours", store?.hours === "Open · Closes 12 AM", `got ${store?.hours}`);
check("Meijer rating", store?.rating === "4.3", `got ${store?.rating}`);
check("Meijer review count", store?.reviewCount === "3.9K", `got ${store?.reviewCount}`);
check("Meijer category", store?.category === "Supermarket", `got ${store?.category}`);
check("Meijer website is meijer.com", !!store?.website?.includes("meijer.com"), `got ${store?.website}`);
check("Meijer directions link", !!store?.directionsUrl?.startsWith("https://www.google.com/maps/dir/"), `got ${store?.directionsUrl}`);
check("Meijer image", store?.image === "https://example.com/meijer-storefront.jpg", `got ${store?.image}`);
check("Meijer source is search", store?.source === "search");

// "Meijer hours" — the intent word is stripped, the card still builds.
const hoursStore = extractStore("Meijer hours", meijerResults);
check("'Meijer hours' extracts a store", !!hoursStore);
check("'Meijer hours' name is Meijer", hoursStore?.name === "Meijer", `got ${hoursStore?.name}`);

// No address + no phone/hours -> no card (falls back to the AI answer).
check(
	"no address means no card",
	extractStore(
		"Meijer",
		[makeResult("Meijer", "https://www.meijer.com/", "Shop Meijer for groceries and more.")],
	) === null,
);

// A person's name must not become a store card.
check(
	"person name is not a store",
	extractStore(
		"Justin kernel",
		[
			makeResult(
				"Justin Terrell Kernel - Kokomo, IN",
				"https://example.com/justin-kernel",
				"Justin Terrell Kernel, a welder in Kokomo, Indiana. Mobile welding and custom fabrication.",
			),
		],
	) === null,
);

// A question gets the AI answer, not a card.
check(
	"question is not a store",
	extractStore("what time does Meijer close", meijerResults) === null,
);

// A "best ..." list query gets the AI answer, not one store's card.
check(
	"'best pizza' is not a store",
	extractStore(
		"best pizza in Kokomo",
		[
			makeResult(
				"ABC Pizza - Kokomo",
				"https://abcpizza.example.com/",
				"ABC Pizza 4.5 ★ (1.2K) · Pizza · Open · Closes 10 PM. 123 Main St, Kokomo, IN 46901. (765) 555-0100.",
			),
		],
	) === null,
);

// A category ("plumbers near me") must not become one plumber's card:
// the query words don't name the business in the results.
check(
	"category query is not a store",
	extractStore(
		"plumbers near me",
		[
			makeResult(
				"ABC Plumbing - Kokomo",
				"https://abcplumbing.example.com/",
				"ABC Plumbing · Open · Closes 5 PM. 456 Elm St, Kokomo, IN 46901. (765) 555-0200.",
			),
		],
	) === null,
);

// Address but no phone and no hours -> no card.
check(
	"address alone is not a card",
	extractStore(
		"Meijer",
		[
			makeResult(
				"Meijer - Kokomo, IN",
				"https://www.meijer.com/stores/kokomo",
				"Meijer · Supermarket. 2301 E Markland Ave, Kokomo, IN 46901.",
			),
		],
	) === null,
);

// Today's hours (Justin's 2026-12-04 request: current day only, not
// the full weekly table). The snippet carries the weekly table; the
// card shows today's row with its open/closed status. Fixed dates so
// the result is deterministic — 2026-12-04 is a Friday.
const weeklyResults = [
	makeResult(
		"Meijer - Kokomo, IN",
		"https://www.meijer.com/stores/kokomo",
		"Meijer 4.3 ★ (3.9K) · Supermarket. Store Hours: Monday – Friday: 6:00 AM – 12:00 AM. Saturday: 6:00 AM – 12:00 AM. Sunday: 6:00 AM – 12:00 AM. 2301 E Markland Ave, Kokomo, IN 46901. (765) 454-7800.",
	),
];
const fridayAfternoon = extractStore(
	"Meijer",
	weeklyResults,
	null,
	"America/Indiana/Indianapolis",
	new Date("2026-12-04T15:00:00-05:00"),
);
check(
	"Friday 3 PM shows today's hours as open",
	fridayAfternoon?.hours === "Open now · Closes 12:00 AM",
	`got ${fridayAfternoon?.hours}`,
);
const fridayEarly = extractStore(
	"Meijer",
	weeklyResults,
	null,
	"America/Indiana/Indianapolis",
	new Date("2026-12-04T02:00:00-05:00"),
);
check(
	"Friday 2 AM shows closed with today's open time",
	fridayEarly?.hours === "Closed · Opens 6:00 AM",
	`got ${fridayEarly?.hours}`,
);
const saturdayMorning = extractStore(
	"Meijer",
	weeklyResults,
	null,
	"America/Indiana/Indianapolis",
	new Date("2026-12-05T10:00:00-05:00"),
);
check(
	"Saturday 10 AM picks Saturday's hours",
	saturdayMorning?.hours === "Open now · Closes 12:00 AM",
	`got ${saturdayMorning?.hours}`,
);
// A store whose Saturday hours differ from its weekday hours — the
// right day's row must be picked, not the weekday one.
const bankResults = [
	makeResult(
		"First Bank - Kokomo, IN",
		"https://firstbank.example.com/kokomo",
		"First Bank · Bank. Hours: Monday – Friday: 9:00 AM – 5:00 PM. Saturday: 10:00 AM – 2:00 PM. 100 Main St, Kokomo, IN 46901. (765) 555-0300.",
	),
];
const bankSaturday = extractStore(
	"First Bank",
	bankResults,
	null,
	"America/Indiana/Indianapolis",
	new Date("2026-12-05T11:00:00-05:00"),
);
check(
	"Saturday picks Saturday's shorter hours",
	bankSaturday?.hours === "Open now · Closes 2:00 PM",
	`got ${bankSaturday?.hours}`,
);
const bankSaturdayLate = extractStore(
	"First Bank",
	bankResults,
	null,
	"America/Indiana/Indianapolis",
	new Date("2026-12-05T15:00:00-05:00"),
);
check(
	"Saturday 3 PM is closed (bank shut at 2 PM)",
	bankSaturdayLate?.hours === "Closed · Opens 10:00 AM",
	`got ${bankSaturdayLate?.hours}`,
);
// The timezone follows the user (Justin's 2026-12-04 request). Friday
// 10 PM in Los Angeles is Saturday 1 AM in Indiana — with the user's
// zone set to Los Angeles, "today" is Friday and the store is open;
// with Indiana time it would read Saturday 1 AM and say closed.
const laFridayNight = extractStore(
	"Meijer",
	weeklyResults,
	null,
	"America/Los_Angeles",
	new Date("2026-12-04T22:00:00-08:00"),
);
check(
	"Los Angeles Friday 10 PM uses LA time, not Indiana time",
	laFridayNight?.hours === "Open now · Closes 12:00 AM",
	`got ${laFridayNight?.hours}`,
);
// A bad timezone never crashes the card — it falls back to Indiana.
const badTz = extractStore(
	"Meijer",
	weeklyResults,
	null,
	"Not/AZone",
	new Date("2026-12-04T15:00:00-05:00"),
);
check(
	"an unknown timezone falls back to Indiana time",
	badTz?.hours === "Open now · Closes 12:00 AM",
	`got ${badTz?.hours}`,
);

console.log("store.test.ts: all checks passed");
