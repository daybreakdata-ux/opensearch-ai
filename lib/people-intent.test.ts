// Run: npx tsx lib/people-intent.test.ts (or node with ts transpilation)
import { parsePeopleQuery } from "./people-intent";

const cases: [string, unknown][] = [
	[
		"What is earl royce of greentown Indianas phone number",
		{ name: "Earl Royce", place: "Greentown Indiana", kind: "phone", wantsPhone: true, wantsAddress: false },
	],
	[
		"phone number for John Smith in Kokomo Indiana",
		{ name: "John Smith", place: "Kokomo Indiana", kind: "phone", wantsPhone: true, wantsAddress: false },
	],
	[
		"Jane Doe's phone number",
		{ name: "Jane Doe", place: null, kind: "phone", wantsPhone: true, wantsAddress: false },
	],
	[
		"What is Daniel Brown jr from Kokomo Indiana phone number and address",
		{ name: "Daniel Brown JR", place: "Kokomo Indiana", kind: "phone", wantsPhone: true, wantsAddress: true },
	],
	[
		"What is Daniel Brown jr from Kokomo Indiana address",
		{ name: "Daniel Brown JR", place: "Kokomo Indiana", kind: "address", wantsPhone: false, wantsAddress: true },
	],
	["Walmart phone number", null],
	["weather in Kokomo", null],
	["how much is a phone", null],
	// Bare name + place (2026-12-31): both halves answered.
	[
		"Bridget Marshall Kokomo Indiana",
		{ name: "Bridget Marshall", place: "Kokomo Indiana", kind: "contact", wantsPhone: true, wantsAddress: true },
	],
	[
		"bridget marshall in kokomo indiana",
		{ name: "Bridget Marshall", place: "Kokomo Indiana", kind: "contact", wantsPhone: true, wantsAddress: true },
	],
	[
		"Daniel Brown Jr Kokomo Indiana",
		{ name: "Daniel Brown JR", place: "Kokomo Indiana", kind: "contact", wantsPhone: true, wantsAddress: true },
	],
	[
		"Mary Ann Smith Fort Wayne Indiana",
		{ name: "Mary Ann Smith", place: "Fort Wayne Indiana", kind: "contact", wantsPhone: true, wantsAddress: true },
	],
	[
		"Bridget Marshall Kokomo IN",
		{ name: "Bridget Marshall", place: "Kokomo IN", kind: "contact", wantsPhone: true, wantsAddress: true },
	],
	// Bare name with no place, and non-people place queries, never route.
	["Bridget Marshall", null],
	["Walmart Kokomo Indiana", null],
	["Best Pizza Kokomo Indiana", null],
	["weather Kokomo Indiana", null],
	["Kokomo Indiana", null],
	["how much is a phone in Kokomo Indiana", null],
];

let failed = 0;
for (const [q, expected] of cases) {
	const got = parsePeopleQuery(q);
	const ok = JSON.stringify(got) === JSON.stringify(expected);
	if (!ok) {
		failed++;
		console.error("FAIL", q, "got", got, "expected", expected);
	} else console.log("ok", q, "->", got);
}
if (failed) process.exit(1);
