// Run: npx tsx lib/people.test.ts
// End-to-end lookup logic against real public-directory snippets
// (fetch stubbed: Tavily search + page fetches return canned records).
import { parsePeopleQuery, parseReversePhoneQuery, parseReverseClarificationReply, parsePeopleClarificationReply } from "./people-intent";
import { lookupPerson, peopleAnswer, lookupPhoneNumber, reversePhoneAnswer } from "./people";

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

// 5. Reverse lookup: bare number, owner corroborated across
// directories, location/address/line sections all answered.
current = [
	{
		title: "765-513-4749 | Kokomo, IN - USPhoneBook",
		url: "https://www.usphonebook.com/765-513-4749",
		content:
			"The phone number (765) 513-4749 belongs to John Q Sample in Kokomo, Indiana. Address: 123 E Markland Ave, Kokomo, IN 46901. Carrier: Verizon Wireless. Line type: Wireless.",
	},
	{
		title: "(765) 513-4749 - ThatsThem",
		url: "https://thatsthem.com/phone/765-513-4749",
		content:
			"765-513-4749 is associated with John Q Sample, Kokomo, IN. 3 spam reports for this number.",
	},
	{
		title: "7655134749 spam reports",
		url: "https://example-spam.example/7655134749",
		content: "7655134749 - 12 reports. Relatives include Jane Other.",
	},
];
const rq = parseReversePhoneQuery("7655134749")!;
const ra = reversePhoneAnswer(await lookupPhoneNumber(rq));
console.log("\n--- Reverse 7655134749 ---\n" + ra + "\n");
check("owner section", ra.includes("**Owner:** **John Q Sample**"));
check("location section", ra.includes("**Location:** **Kokomo, IN**"));
check("address section", ra.includes("123 E Markland Ave, Kokomo, IN 46901"));
check("line section", ra.includes("Wireless line"));
check("no deflection", !/do not have access/i.test(ra));

// 6. Reverse follow-up resolves the number from context.
const rq2 = parseReversePhoneQuery("Who's phone number is it", [
	"7655134749",
	"Who's phone number is it",
])!;
check("follow-up digits", rq2.digits === "7655134749" && rq2.followUp);

// 7. Reverse not listed: explicit per section, never deflection.
current = [
	{
		title: "765-513-4749 area code",
		url: "https://example.example/area-code/765",
		content: "765-513-4749 uses the 765 area code in Indiana.",
	},
];
const ra3 = reversePhoneAnswer(await lookupPhoneNumber(rq));
console.log("--- Reverse not listed ---\n" + ra3 + "\n");
check("owner not listed stated", ra3.includes("No publicly listed owner"));
check("address not listed stated", ra3.includes("No publicly listed street address"));
check("checked named", ra3.includes("TruePeopleSearch"));
check("no deflection 2", !/do not have access/i.test(ra3));


// 8. Reverse conflicting records (Justin's 2027-01-01 screenshot
// shape): three different owners in TN/IN/OR, glued surname,
// carrier-city artifact. Must ask clarification with grouped
// options — no mixed pairing, no Cincinnati location.
current = [
	{
		title: "765-513-4749 - USPhoneBook",
		url: "https://www.usphonebook.com/765-513-4749",
		content:
			"The phone number (765) 513-4749 belongs to Theodore Stephenson in La Vergne, Tennessee. Address: 224 Quiet Ln, La Vergne, TN 37086. Carrier: Cincinnati Bell. Line type: Wireless. Location: Cincinnati, OH.",
	},
	{
		title: "(765) 513-4749 - ThatsThem",
		url: "https://thatsthem.com/phone/765-513-4749",
		content:
			"765-513-4749 belongs to Danielle Fillmoreinclude relatives in Muncie, Indiana. Address: 6409 N Bobtail Dr, Muncie, IN 47304.",
	},
	{
		title: "7655134749 - Whitepages",
		url: "https://www.whitepages.com/phone/765-513-4749",
		content:
			"Owner: Jon M Boss, Hillsboro, OR. Phone (765) 513-4749. Address: 20 NE Tandem Way, Hillsboro, OR 97124. This number is flagged in spam reports. Check if this number is spam.",
	},
];
const conflictResult = await lookupPhoneNumber(rq);
const ca = reversePhoneAnswer(conflictResult);
console.log("\n--- Reverse conflicting (clarification) ---\n" + ca + "\n");
check("clarification asked", ca.includes("Which one matches?"));
check("clarification marker", ca.includes("I found a few different listings for **(765) 513-4749**"));
check("glued name fixed", ca.includes("Danielle Fillmore") && !ca.includes("Fillmoreinclude"));
check("no carrier city location", !ca.includes("Cincinnati, OH"));
const theoLine = ca.split("\n").find((l) => l.includes("Theodore Stephenson")) ?? "";
const daniLine = ca.split("\n").find((l) => l.includes("Danielle Fillmore")) ?? "";
check("theodore paired with TN only", theoLine.includes("La Vergne") && !theoLine.includes("Muncie") && !theoLine.includes("Hillsboro"), theoLine);
check("danielle paired with Muncie only", daniLine.includes("Muncie") && !daniLine.includes("La Vergne") && !daniLine.includes("Hillsboro"), daniLine);
check("no sporadic owner section", !ca.includes("**Owner:**"));

// 9. Clarification reply resolves: city reply and option reply.
const priorClarify = [
	{ role: "user", content: "Whos number is (765) 513-4749" },
	{ role: "assistant", content: ca },
];
const replyQ = parseReverseClarificationReply("Muncie", priorClarify)!;
check("city reply routes", replyQ?.digits === "7655134749" && replyQ?.clarification === "Muncie");
const resolved = reversePhoneAnswer(await lookupPhoneNumber(replyQ));
console.log("--- Reverse clarification resolved (Muncie) ---\n" + resolved + "\n");
check("resolved owner", resolved.includes("**Owner:** **Danielle Fillmore**"));
check("resolved address hers", resolved.includes("6409 N Bobtail Dr, Muncie, IN 47304"));
check("resolved no TN address", !resolved.includes("224 Quiet Ln"));
check("resolved no question", !resolved.includes("Which one matches?"));
const optQ = parseReverseClarificationReply("1", priorClarify)!;
const optResolved = reversePhoneAnswer(await lookupPhoneNumber(optQ));
check("option reply resolves", optResolved.includes("**Owner:**") && !optResolved.includes("Which one matches?"), optResolved.split("\n")[0]);
check("unrelated reply no route", parseReverseClarificationReply("weather in Kokomo tomorrow", priorClarify) === null);
check("reply without clarification no route", parseReverseClarificationReply("Muncie", [{ role: "assistant", content: "Some answer" }]) === null);

// 10. Strong single candidate answers directly (no clarification).
current = [
	{
		title: "765-513-4749 | Kokomo, IN - USPhoneBook",
		url: "https://www.usphonebook.com/765-513-4749",
		content:
			"The phone number (765) 513-4749 belongs to John Q Sample in Kokomo, Indiana. Address: 123 E Markland Ave, Kokomo, IN 46901. Carrier: Verizon Wireless. Line type: Wireless.",
	},
	{
		title: "(765) 513-4749 - ThatsThem",
		url: "https://thatsthem.com/phone/765-513-4749",
		content:
			"765-513-4749 is associated with John Q Sample, Kokomo, IN.",
	},
	{
		title: "(765) 513-4749 - AnyWho",
		url: "https://www.anywho.com/phone/765-513-4749",
		content: "Owner: John Sample, Kokomo, IN. (765) 513-4749.",
	},
];
const strong = reversePhoneAnswer(await lookupPhoneNumber(rq));
check("strong candidate direct", strong.includes("**Owner:** **John Q Sample**") && !strong.includes("Which one matches?"));

// 11. Forward adversarial: directory page with target + relatives
// + a same-name stranger. Must return the target's number only.
current = [
	{
		title: "Daniel Brown in Kokomo, IN | TruePeopleSearch",
		url: "https://www.truepeoplesearch.com/find/person/daniel-brown",
		content:
			"Daniel Brown Jr, Kokomo, IN. Phone numbers for Daniel Brown Jr: (765) 457-4917. Current address: 1119 S Buckeye St, Kokomo, IN 46902. Relatives include Judy Brown, phone (765) 555-0111. Daniel Brown in Auburn, Indiana, phone (260) 333-3349 belongs to Daniel Nathan Brown.",
	},
	{
		title: "Daniel Brown Jr Kokomo IN - UnMask",
		url: "https://unmask.com/Daniel-Brown/IN-Kokomo/",
		content:
			"Daniel Brown Jr, Kokomo, IN. Phone Numbers: (765) 457-4917. Address History: 1119 S Buckeye St, Kokomo, IN 46902. Relatives include Judy Brown (765) 210-9999.",
	},
];
const adv = peopleAnswer((await lookupPerson(q1))!);
console.log("--- Forward adversarial relatives ---\n" + adv + "\n");
check("target number first", adv.includes("**(765) 457-4917**"));
check("relative number excluded", !adv.includes("555-0111") && !adv.includes("210-9999"));
check("stranger number excluded", !adv.includes("333-3349"));

// 12. Forward same-name different-city, no place given, tied
// evidence: clarify instead of asserting one.
current = [
	{
		title: "John Smith in Kokomo, IN | Information.com",
		url: "https://information.com/people/john-smith/kokomo-in/",
		content:
			"John Smith of Kokomo, Indiana. Phone numbers associated with John Smith are (765) 457-1111. Current address: 100 E Markland Ave, Kokomo, IN 46901.",
	},
	{
		title: "John Smith in Fort Wayne, IN | UnMask",
		url: "https://unmask.com/John-Smith/IN-Fort-Wayne/",
		content:
			"John Smith of Fort Wayne, Indiana. Phone numbers associated with John Smith are (260) 333-2222. Current address: 200 W Wayne St, Fort Wayne, IN 46802.",
	},
];
const tieQ = parsePeopleQuery("John Smith phone number")!;
const tieResult = await lookupPerson(tieQ);
const tieAnswer = peopleAnswer(tieResult!);
console.log("--- Forward same-name tie (clarification) ---\n" + tieAnswer + "\n");
check("forward clarification asked", tieAnswer.includes("Which one matches?"));
check("forward clarification marker", tieAnswer.includes("I found a few different listings for **John Smith**"));
const tiePrior = [
	{ role: "user", content: "John Smith phone number" },
	{ role: "assistant", content: tieAnswer },
];
const cityReply = parsePeopleClarificationReply("Kokomo Indiana", tiePrior)!;
check("forward city reply routes", cityReply?.name === "John Smith" && !!cityReply?.place);
const tieResolved = peopleAnswer((await lookupPerson(cityReply))!);
console.log("--- Forward clarification resolved ---\n" + tieResolved + "\n");
check("forward resolved Kokomo number", tieResolved.includes("(765) 457-1111"));
check("forward resolved no question", !tieResolved.includes("Which one matches?"));


if (failed) process.exit(1);
console.log("all people tests passed");
}
main();
