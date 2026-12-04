// API-source detection (Justin's 2026-12-02 rule, corrected
// 2026-12-04): an API endpoint must never be SHOWN to the user as a
// source — not as a citation, not in the Sources list, not in the
// verify card — because it reveals how the app functions. But the
// answer MAY draw on API data: the model still sees API results and
// can use them, the client just hides them from the user. So this is
// a marker, not a filter — `toBingResults` (app/actions.ts) tags each
// result with `isApi` instead of dropping it, and the client
// (app/chatpage.tsx, components/web-references.tsx) skips tagged
// results when rendering. Shared here (not in actions.ts, which is
// "use server") so both the server and the client can use it.
//
// An API host (api.example.com), an /api/ path segment, or a
// versioned /v1/… path is an endpoint, not a page. Deliberately
// strict: a docs page that happens to live under /api/ counts as an
// API too, rather than risk exposing a real endpoint. (A page merely
// ABOUT APIs, like /blog/how-apis-work, has no standalone "api" path
// segment and is kept.)
export function isApiUrl(rawUrl: string): boolean {
	let u: URL;
	try {
		u = new URL(rawUrl);
	} catch {
		return false;
	}
	const host = u.hostname.toLowerCase();
	const path = u.pathname.toLowerCase();
	if (host.startsWith("api.")) return true;
	if (/(^|\/)api(\/|$)/.test(path)) return true;
	if (/^\/v\d+(\/|$)/.test(path)) return true;
	return false;
}

/** True when a search result is an API endpoint and must never be
 * shown to the user as a source. Checks the server-set `isApi` flag
 * first, and falls back to the URL itself — so results cached before
 * the flag existed (the 1 h search cache) are still caught. */
export function isApiResult(result: { isApi?: boolean; url?: string }): boolean {
	if (result.isApi === true) return true;
	if (typeof result.url === "string" && result.url) {
		return isApiUrl(result.url);
	}
	return false;
}
