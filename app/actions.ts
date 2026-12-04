"use server";

import { Session } from "next-auth";
import { BingResults } from "./types";
import { revalidatePath } from "next/cache";
import { Supermemory } from "supermemory";
import { getSettings } from "@/lib/admin";
import { resolveLocation } from "@/lib/location";
import { isApiUrl } from "@/lib/api-source";

const supermemory = new Supermemory({
	apiKey: process.env.SUPERMEMORY_API_KEY,
});

// Supermemory v5 is namespace-first: one namespace per user. The user's
// Google email is the namespace (replaces the old containerTags
// [email, "opensearch"] scoping). v5 namespaces must match
// /^[a-zA-Z0-9_:-]+$/ — a raw email fails validation (@ and . are rejected,
// which used to 400 every memory call), so any other character becomes "-".
// Same email always maps to the same namespace.
const namespaceFor = (email: string) =>
	email.replace(/[^a-zA-Z0-9_:-]/g, "-");

interface TavilyResult {
	title: string;
	url: string;
	content: string;
	score?: number;
	favicon?: string;
}

interface TavilyResponse {
	results?: TavilyResult[];
	// Returned when include_images is set: image URLs relevant to the query.
	images?: (string | { url?: string })[];
}

// Map Tavily's result shape onto the app's existing BingResults shape so
// the chat route and the WebReferences UI keep working unchanged.
// Tavily even returns a favicon per result, which the UI uses.
// Re-rank so results that actually match the whole query come first.
// Tavily can return results that only match part of a name (Justin's
// 2026-11-30 report: "Justin kernel" returned Justin Grant / Justin
// Ekstrom / Justin Kent Clouser — other people who share the first
// name). A result whose title + snippet contains every significant word
// of the query outranks one that only matches some of them; ties keep
// Tavily's order (Array.sort is stable), so this only ever promotes
// better matches, never drops a result.
const QUERY_STOPWORDS = new Set([
	"the", "a", "an", "and", "or", "of", "to", "in", "on", "at", "for",
	"is", "are", "was", "were", "who", "what", "where", "when", "why",
	"how", "do", "does", "did", "can", "could", "should", "would",
	"best", "near", "by", "with", "from",
]);
const significantQueryWords = (query: string) =>
	query
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter((w) => w.length > 1 && !QUERY_STOPWORDS.has(w));

const toBingResults = (query: string, data: TavilyResponse): BingResults => {
	// Tavily's images are query-level, not per-result; hand them out in
	// order so source cards can show a picture when one exists.
	const images = (data.images ?? [])
		.map((img) => (typeof img === "string" ? img : img?.url))
		.filter((src): src is string => Boolean(src));
	// API results are KEPT, not dropped (Justin's 2026-12-04
	// correction): the model may draw on API data, but the user must
	// never see which API was used. So each result is tagged with
	// `isApi` and the client hides tagged results from citations,
	// the Sources list and the verify card (lib/api-source.ts). The
	// numbering is unchanged — the model cites [n] by index into
	// this same list, and the client maps it back before hiding.
	const results = (data.results ?? [])
		.map((result, index) => {
		let hostname = "";
		let scheme = "https";
		try {
			const url = new URL(result.url);
			hostname = url.hostname;
			scheme = url.protocol.replace(":", "");
		} catch {
			// leave hostname empty; the UI falls back gracefully
		}
		return {
			title: result.title,
			url: result.url,
			description: result.content,
			is_source_local: false,
			is_source_both: false,
			// True when the URL is an API endpoint: the client never
			// shows this result as a source (Justin's 2026-12-04
			// correction), but the model still sees it and may use
			// its data.
			isApi: isApiUrl(result.url),
			language: "en",
			family_friendly: true,
			type: "search",
			subtype: "web",
			profile: {
				name: hostname,
				url: result.url,
				long_name: hostname,
				img: "",
			},
			meta_url: {
				scheme,
				netloc: hostname,
				hostname,
				favicon: result.favicon ?? "",
				path: "",
			},
			// The card renders this when present; undefined keeps text-only.
			thumbnail: images[index] ? { src: images[index] } : undefined,
		};
	});

	// Promote the results that match the whole query (see above).
	const words = significantQueryWords(query);
	if (words.length > 0) {
		const matchCount = (r: (typeof results)[number]) => {
			const text = `${r.title} ${r.description}`.toLowerCase();
			return words.filter((w) => text.includes(w)).length;
		};
		results.sort((a, b) => matchCount(b) - matchCount(a));
	}

	return {
		query: { original: query } as BingResults["query"],
		mixed: { type: "mixed", main: [], top: [], side: [] },
		type: "search",
		web: {
			type: "web",
			results,
			family_friendly: true,
		},
	} as unknown as BingResults;
};

// Short-lived result cache (Justin's 2026-12-02 request, item 3).
// Module-level Map, so it lives as long as the server instance is warm.
// Key is the final search query (question + location, normalized).
const SEARCH_CACHE = new Map<string, { results: BingResults; at: number }>();
const SEARCH_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const SEARCH_CACHE_MAX = 100;
const searchCacheKey = (searchQuery: string) =>
	searchQuery.trim().toLowerCase().replace(/\s+/g, " ");
// Queries about right-now information must always be fresh — never
// served from cache, never stored in it.
const TIME_SENSITIVE_RE =
	/\b(today|tonight|now|live|current|latest|breaking|news|score|weather|price|stock|yesterday|tomorrow|this week|this month|right now)\b/i;

// Tavily has no server-side timeout by default — a slow "advanced"
// search can hang the whole answer (Justin's 2026-12-04 report: a
// "Meijer" search took 30+ s). Cap each attempt at 15 s and, when
// "advanced" is too slow, fall back to "basic" (much faster) rather
// than making the user wait or returning nothing. Every attempt logs
// its depth and duration with a [timing] prefix so a slow search can
// be pinpointed in the Vercel logs.
const TAVILY_TIMEOUT_MS = 15000;

const fetchTavily = async (
	searchQuery: string,
	depth: "basic" | "advanced",
	settings: { tavilyMaxResults: number; tavilyIncludeImages: boolean },
): Promise<TavilyResponse | null> => {
	const start = Date.now();
	try {
		const response = await fetch("https://api.tavily.com/search", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				api_key: process.env.TAVILY_API_KEY,
				query: searchQuery,
				max_results: settings.tavilyMaxResults,
				search_depth: depth,
				include_images: settings.tavilyIncludeImages,
			}),
			signal: AbortSignal.timeout(TAVILY_TIMEOUT_MS),
		});
		if (!response.ok) {
			console.error(
				`[timing] Tavily ${depth} failed ${response.status} after ${Date.now() - start}ms for "${searchQuery}"`,
			);
			return null;
		}
		const data = (await response.json()) as TavilyResponse;
		console.log(
			`[timing] Tavily ${depth} ${Date.now() - start}ms for "${searchQuery}"`,
		);
		return data;
	} catch (e) {
		// AbortError = the 15 s timeout fired; anything else is a
		// network/parse failure. Either way the caller falls back.
		const timedOut = e instanceof Error && e.name === "AbortError";
		console.error(
			`[timing] Tavily ${depth} ${timedOut ? "timed out" : "failed"} after ${Date.now() - start}ms for "${searchQuery}"`,
		);
		return null;
	}
};

export const getSearchResultsFromMemory = async (
	query: string,
	user: Session | null,
	locationOverride?: string | null,
): Promise<BingResults | null> => {
	if (!query || !user?.user) return null;

	// Auto-save of each query as a memory REMOVED 2026-12-02 (Justin's
	// decision — the per-search memory lookup is gone, so saving every
	// query was pointless latency on every search; the awaited
	// supermemory.add call delayed the results). The "Saved memories"
	// viewer still works — memories are only added manually now.

	try {
		// Location-aware search (Justin's request 2026-11-30): the user's
		// location (manual override, else Vercel IP geolocation) is
		// appended to the web search so local results surface, and it is
		// returned with the results so the answer can prioritize it.
		const location = await resolveLocation(locationOverride);
		const city = location?.split(",")[0]?.trim() ?? "";
		const searchQuery =
			location && city && !query.toLowerCase().includes(city.toLowerCase())
				? `${query}, ${location}`
				: query;

		// Short-lived result cache (Justin's 2026-12-02 request, item 3):
		// a repeat question answers from cache instead of re-running
		// Tavily. Best-effort on Vercel serverless — in-memory, so it
		// only helps while a function instance is warm; a durable cache
		// would need KV (Upstash Redis, the same step the admin settings
		// need). TTL 1 hour. Time-sensitive queries bypass it entirely
		// and always fetch fresh.
		if (!TIME_SENSITIVE_RE.test(query)) {
			const key = searchCacheKey(searchQuery);
			const cached = SEARCH_CACHE.get(key);
			if (cached && Date.now() - cached.at < SEARCH_CACHE_TTL_MS) {
				console.log(`[timing] search cache hit for "${searchQuery}"`);
				return cached.results;
			}
		}

		// Search parameters come from the admin center (/admin); the
		// defaults below are only the fallback when KV is not connected.
		const settings = await getSettings();
		// "advanced" first (the default — it ranks whole-query matches
		// higher, the "Justin kernel" fix), but if it is too slow, fall
		// back to "basic" instead of making the user wait. When the
		// admin setting is already "basic", just run basic.
		let data: TavilyResponse | null = null;
		if (settings.tavilySearchDepth === "advanced") {
			data = await fetchTavily(searchQuery, "advanced", settings);
			if (!data) {
				console.log(
					`[timing] Tavily advanced too slow for "${searchQuery}", falling back to basic`,
				);
				data = await fetchTavily(searchQuery, "basic", settings);
			}
		} else {
			data = await fetchTavily(searchQuery, "basic", settings);
		}

		if (!data) {
			console.error("Tavily search failed");
			return null;
		}

		const results = {
			...toBingResults(query, data),
			location: location ?? undefined,
		};
		// Store it for the next identical question (unless it's about
		// right-now information, which must stay fresh).
		if (!TIME_SENSITIVE_RE.test(query)) {
			SEARCH_CACHE.set(searchCacheKey(searchQuery), {
				results,
				at: Date.now(),
			});
			// Cap the size so a warm instance can't grow without bound.
			if (SEARCH_CACHE.size > SEARCH_CACHE_MAX) {
				const oldest = SEARCH_CACHE.keys().next().value;
				if (oldest !== undefined) SEARCH_CACHE.delete(oldest);
			}
		}
		return results;
	} catch (e) {
		console.error("Error searching", e);
		return null;
	}
};

export const getMemories = async (user: Session | null) => {
	if (!user?.user?.email) return null;

	try {
		// v5 list returns the formed memory text directly — no per-memory
		// fetch round-trip needed any more.
		const smResponse = await supermemory.list(
			namespaceFor(user.user.email),
			"memories",
			{ limit: 100 },
		);

		return smResponse.memories
			.filter((memory) => memory.isLatest && !memory.isForgotten)
			.map((memory) => ({
				memory: memory.memory ?? "No memory content",
				id: memory.id,
			}));
	} catch (e) {
		console.error("Error getting memories", e);
		return null;
	}
};

export const deleteMemory = async (memoryId: string, user: Session | null) => {
	if (!memoryId || !user?.user) return null;

	console.log(memoryId);

	try {
		// v5 has no direct "delete memory" call. Forgetting removes the
		// memory from recall (the v5-sanctioned equivalent of deleting it
		// from the UI); the source document is left alone.
		await supermemory.memories.forget(namespaceFor(user.user.email!), {
			ids: [memoryId],
		});
	} catch (e) {
		return null;
	}

	revalidatePath("/");

	return true;
};

export const createCustomMemory = async (
	memoryText: string,
	user: Session | null,
) => {
	if (!memoryText || !user?.user) return null;

	try {
		if (!user?.user?.email) throw new Error("User email is required");

		// v5 add returns { id, status } — the memory text itself is formed
		// asynchronously, so return the submitted text for the optimistic
		// UI update; the list refresh picks up the formed memory.
		const res = await supermemory.add(namespaceFor(user.user.email), {
			content: memoryText,
		});
		return {
			id: res.id,
			memory: memoryText,
		};
	} catch (e) {
		console.error("Error creating memory", e);
		return null;
	}
};
