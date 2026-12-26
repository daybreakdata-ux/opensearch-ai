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
