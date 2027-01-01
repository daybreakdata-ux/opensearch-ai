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

// Reverse phone lookup (2026-12-31): bare/formatted/explicit
// numbers and the whose-number follow-up route; other numbers and
// other questions don't.
import { parseReversePhoneQuery } from "./people-intent";

const reverseCases: [string, string[], unknown][] = [
	["7655134749", [], { digits: "7655134749", formatted: "(765) 513-4749", followUp: false }],
	["765-513-4749", [], { digits: "7655134749", formatted: "(765) 513-4749", followUp: false }],
	["(765) 513-4749", [], { digits: "7655134749", formatted: "(765) 513-4749", followUp: false }],
	["+1 765 513 4749", [], { digits: "7655134749", formatted: "(765) 513-4749", followUp: false }],
	["who is 765-513-4749", [], { digits: "7655134749", formatted: "(765) 513-4749", followUp: false }],
	["Who's number is 7655134749?", [], { digits: "7655134749", formatted: "(765) 513-4749", followUp: false }],
	["reverse lookup 765-513-4749", [], { digits: "7655134749", formatted: "(765) 513-4749", followUp: false }],
	["who called me from 765-513-4749", [], { digits: "7655134749", formatted: "(765) 513-4749", followUp: false }],
	["is 765-513-4749 spam", [], { digits: "7655134749", formatted: "(765) 513-4749", followUp: false }],
	// Justin's exact follow-up after searching the bare number.
	["Who's phone number is it", ["7655134749", "Who's phone number is it"], { digits: "7655134749", formatted: "(765) 513-4749", followUp: true }],
	["whose number is this?", ["765-513-4749"], { digits: "7655134749", formatted: "(765) 513-4749", followUp: true }],
	["who called me", ["7655134749"], { digits: "7655134749", formatted: "(765) 513-4749", followUp: true }],
	// No number in context: no route.
	["Who's phone number is it", [], null],
	["Who's phone number is it", ["Bridget Marshall Kokomo Indiana"], null],
	// Not lookups.
	["order number 7655134749", [], null],
	["tracking 7655134749", [], null],
	["call 765-513-4749 at 5", [], null],
	["weather in Kokomo", [], null],
	["Bridget Marshall Kokomo Indiana", [], null],
	["12345", [], null],
	["76551347499", [], null],
];

let reverseFailed = 0;
for (const [q, prior, expected] of reverseCases) {
	const got = parseReversePhoneQuery(q, prior);
	const ok = JSON.stringify(got) === JSON.stringify(expected);
	if (!ok) {
		reverseFailed++;
		console.error("FAIL reverse", q, "got", got, "expected", expected);
	} else console.log("ok reverse", q, "->", got);
}
if (reverseFailed) process.exit(1);

// Clarification replies (2027-01-01): short picks resolve only
// when Orion just asked which listing matches.
import {
	parseReverseClarificationReply,
	parsePeopleClarificationReply,
} from "./people-intent";

const clarifyPrior = [
	{ role: "user", content: "Whos number is (765) 513-4749" },
	{
		role: "assistant",
		content:
			"I found a few different listings for **(765) 513-4749**, and they don't line up...\n\n1. **Danielle Fillmore** — Muncie, IN\n\nWhich one matches?",
	},
];
const clarifyCases: [string, unknown][] = [
	["Muncie", { digits: "7655134749", formatted: "(765) 513-4749", followUp: true, clarification: "Muncie" }],
	["2", { digits: "7655134749", formatted: "(765) 513-4749", followUp: true, clarification: "2" }],
	["the Kokomo one", { digits: "7655134749", formatted: "(765) 513-4749", followUp: true, clarification: "the Kokomo one" }],
	["weather in Kokomo", null],
	["765-457-4917", null], // fresh number = fresh lookup
];
let clarifyFailed = 0;
for (const [q, expected] of clarifyCases) {
	const got = parseReverseClarificationReply(q, clarifyPrior);
	const ok = JSON.stringify(got) === JSON.stringify(expected);
	if (!ok) {
		clarifyFailed++;
		console.error("FAIL clarify", q, "got", got, "expected", expected);
	} else console.log("ok clarify", q, "->", got);
}
if (parseReverseClarificationReply("Muncie", []) !== null) {
	clarifyFailed++;
	console.error("FAIL clarify without prior question routed");
}
const peoplePrior = [
	{ role: "user", content: "John Smith phone number" },
	{
		role: "assistant",
		content:
			"I found a few different listings for **John Smith**, and they don't line up...\n\nWhich one matches?",
	},
];
const peopleReply = parsePeopleClarificationReply("Kokomo Indiana", peoplePrior);
if (!peopleReply || peopleReply.name !== "John Smith" || !peopleReply.place) {
	clarifyFailed++;
	console.error("FAIL people clarify reply", peopleReply);
} else console.log("ok people clarify ->", peopleReply);
if (clarifyFailed) process.exit(1);
