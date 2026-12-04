// Validation for lib/air-quality-intent.ts — run before every publish
// that touches the air-quality router:
//   npx ts-node --compiler-options '{"module":"commonjs","target":"es2019"}' lib/air-quality-intent.test.ts
// Exit code 0 = every case passed; non-zero lists the failures.
// This is a standalone check, not part of the app bundle — it is
// never imported by any page or route.
import { isAirQualityQuery } from "./air-quality-intent";

type Expected = boolean;

// [query, expected] — expected true means "routes to the air-quality card".
const CASES: [string, Expected][] = [
	// Air-quality questions.
	["air quality", true],
	["what's the air quality", true],
	["air quality in Kokomo", true],
	["air quality in Indianapolis", true],
	["what is the aqi", true],
	["what's the aqi today", true],
	["aqi", true],
	["air pollution", true],
	["is the air bad today", true],
	["how bad is the air", true],
	["smog", true],
	["is there smog today", true],
	["pm2.5", true],
	["what's the pm2.5", true],
	["pm10", true],
	["pollution in Kokomo", true],
	["air quality index", true],
	["is the air healthy", true],
	["is the air ok to breathe", true],
	["is it safe to breathe", true],
	["air quality today", true],

	// NOT air quality — must fall through (to weather or normal search).
	["air conditioner repair", false],
	["air fryer recipes", false],
	["best air quality monitor", false],
	["air quality sensor", false],
	["air quality purifier", false],
	["noise pollution", false],
	["light pollution", false],
	["water pollution", false],
	["air filter replacement", false],
	["what is air", false],
	["air mattress", false],
	["weather today", false],
	["is it going to rain", false],
	["what time is it", false],
	["best pizza in Kokomo", false],
];

let failures = 0;
for (const [query, expected] of CASES) {
	const got = isAirQualityQuery(query);
	if (got !== expected) {
		failures++;
		console.log(
			`FAIL "${query}"\n  expected: ${expected}\n  got:      ${got}`,
		);
	}
}
console.log(
	`${CASES.length - failures}/${CASES.length} air-quality-intent cases passed.`,
);
if (failures > 0) throw new Error(`${failures} air-quality-intent case(s) failed`);
