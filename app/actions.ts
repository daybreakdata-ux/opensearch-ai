"use server";

import { Session } from "next-auth";
import { BingResults } from "./types";
import { revalidatePath } from "next/cache";
import { Supermemory } from "supermemory";
import { getSettings } from "@/lib/admin";
import { resolveLocation } from "@/lib/location";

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
	const results = (data.results ?? []).map((result, index) => {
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

export const getSearchResultsFromMemory = async (
	query: string,
	user: Session | null,
	locationOverride?: string | null,
): Promise<BingResults | null> => {
	if (!query || !user?.user) return null;

	try {
		if (!user?.user?.email) throw new Error("User email is required");

		// Save the query as a memory (v5: add a document to the user's
		// namespace; extraction into memories happens asynchronously).
		// The raw query is saved — never the location-appended one.
		await supermemory.add(namespaceFor(user.user.email), {
			content: query,
		});
	} catch (e) {
		console.error("Error creating memory", e);
	}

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

		// Search parameters come from the admin center (/admin); the
		// defaults below are only the fallback when KV is not connected.
		const settings = await getSettings();
		const response = await fetch("https://api.tavily.com/search", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				api_key: process.env.TAVILY_API_KEY,
				query: searchQuery,
				max_results: settings.tavilyMaxResults,
				search_depth: settings.tavilySearchDepth,
				include_images: settings.tavilyIncludeImages,
			}),
		});

		if (!response.ok) {
			console.error("Tavily search failed", response.status);
			return null;
		}

		const data = (await response.json()) as TavilyResponse;
		return { ...toBingResults(query, data), location: location ?? undefined };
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
