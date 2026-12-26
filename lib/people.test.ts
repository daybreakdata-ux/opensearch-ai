// Run: npx tsx lib/people.test.ts
// End-to-end lookup logic against real public-directory snippets
// (fetch stubbed: Tavily search + page fetches return canned records).
import { parsePeopleQuery } from "./people-intent";
import { lookupPerson, peopleAnswer } from "./people";

process.env.TAVILY_API_KEY = "test";

const DANIEL = [
	{
		title: "Daniel Brown in Kokomo, IN | Information.com",
		url: "https://information.com/people/daniel-brown/kokomo-in/",
		content:
			"Daniel Brown JR of Kokomo, Indiana. Daniel Brown's current address is 1119 S Buckeye Street, Kokomo, IN 46902. Phone numbers associated with Daniel Brown JR are (765) 457-4917 and (765) 210-8262.",
	},
	{
		title: "Daniel Brown Jr Kokomo IN - UnMask",
		url: "https://unmask.com/Daniel-Brown/IN-Kokomo/",
		content:
			"Daniel Brown Jr, Kokomo, IN. Phone Numbers: (765) 457-4917. Address History: 1119 S Buckeye St, Kokomo, IN 46902; 3001 Elva Drive, Kokomo, IN 46902. Relatives include Judy Brown.",
	},
	{
		title: "Daniel Brown Auburn IN - 411",
		url: "https://www.411.com/person-search/Daniel-Brown/IN/Auburn",
		content:
			"Daniel Brown Jr in Auburn, Indiana. Address: 110 W 1st St, Auburn, IN 46706. Phone (260) 333-3349 belongs to Daniel Nathan Brown.",
	},
];

const EARL = [
	{
		title: "Earl Royce Greentown IN - Information.com",
		url: "https://information.com/people/earl-royce/greentown-in/",
		content:
			"Earl Royce of Greentown, Indiana. Phone numbers: (765) 854-1458, (765) 461-6289.",
	},
	{
		title: "Earl Royce - UnMask",
		url: "https://unmask.com/Earl-Royce/IN-Greentown/",
		content:
			"Earl Royce, Greentown, IN. Phone Numbers: (765) 854-1458, (765) 457-6190.",
	},
];

let current = DANIEL;
// @ts-expect-error stub
globalThis.fetch = async (url: string, opts?: { body?: string }) => {
	if (String(url).includes("api.tavily.com")) {
		return {
			ok: true,
			json: async () => ({ results: current }),
			headers: { get: () => "application/json" },
			text: async () => "",
		};
	}
	return {
		ok: false,
		json: async () => ({}),
		headers: { get: () => "text/html" },
		text: async () => "",
	};
};

async function main() {
let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
	console.log(cond ? "ok" : "FAIL", label, extra);
	if (!cond) failed++;
};

// 1. Justin's query: phone AND address — both halves answered.
current = DANIEL;
const q1 = parsePeopleQuery(
	"What is Daniel Brown jr from Kokomo Indiana phone number and address",
)!;
const r1 = await lookupPerson(q1);
const a1 = peopleAnswer(r1!);
console.log("\n--- Daniel Brown Jr (phone + address) ---\n" + a1 + "\n");
check("phone present", a1.includes("(765) 457-4917"));
check("address present", a1.includes("1119 S Buckeye St, Kokomo, IN 46902"));
check("address deduped Street/St", (a1.match(/1119 S Buckeye/g) ?? []).length === 1);
check("Auburn address not first", a1.indexOf("Buckeye") < a1.indexOf("Auburn") || !a1.includes("Auburn"));

// 2. Earl Royce regression: phone-only, no address section forced.
current = EARL;
const q2 = parsePeopleQuery(
	"What is earl royce of greentown Indianas phone number",
)!;
const a2 = peopleAnswer((await lookupPerson(q2))!);
console.log("--- Earl Royce (phone) ---\n" + a2 + "\n");
check("earl number first", a2.startsWith("**(765) 854-1458**"));
check("no address label", !a2.includes("**Address:**"));

// 3. Address-only leads with address.
current = DANIEL;
const q3 = parsePeopleQuery(
	"What is Daniel Brown jr from Kokomo Indiana address",
)!;
const a3 = peopleAnswer((await lookupPerson(q3))!);
console.log("--- Daniel Brown Jr (address only) ---\n" + a3 + "\n");
check("address leads", a3.startsWith("**1119 S Buckeye St, Kokomo, IN 46902**"));

// 4. Address asked but not listed: said explicitly, not omitted.
current = EARL;
const q4 = parsePeopleQuery(
	"What is earl royce of greentown Indiana phone number and address",
)!;
const a4 = peopleAnswer((await lookupPerson(q4))!);
console.log("--- Earl Royce (phone + address, none listed) ---\n" + a4 + "\n");
check("phone still answered", a4.includes("(765) 854-1458"));
check("missing address stated", a4.includes("No publicly listed street address"));

if (failed) process.exit(1);
console.log("all people tests passed");
}
main();
