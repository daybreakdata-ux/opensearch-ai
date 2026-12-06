// Shopping data for the intent router (Justin's 2026-12-06 request,
// part 4): SerpApi Google Shopping, free 250 searches/month with
// no card (verified 2026-12-06). One search per shopping query,
// cached 6 h per query (like currency) so repeat questions don't
// burn the quota. Failures are never cached and the caller falls
// back to the normal Tavily + Gemini search.
//
// The API key lives in the Vercel env var SERPAPI_API_KEY (Justin's
// step — sign up at serpapi.com, paste the key in Vercel). It is
// read server-side only, in this route handler — the key never
// reaches the client; only the product data does. With no key set,
// getShopping returns null and shopping questions fall back to the
// normal search, never an error card.
//
// This is structured data for the shopping card, NOT a cited search
// source — the same distinction as the weather/currency/air-quality
// cards. The route bypasses Tavily entirely, so no API ever appears
// as a source.
import { cacheGet, cacheSet } from "./kv-cache";

export interface ShoppingProduct {
	title: string;
	/** Display price as SerpApi returns it, e.g. "$24.99". */
	price: string;
	/** Numeric price when SerpApi gives one, for sorting. */
	extractedPrice?: number;
	/** Merchant, e.g. "Walmart". */
	source: string;
	rating?: number;
	reviews?: number;
	/** Small Google-hosted thumbnail URL (encrypted-tbn). */
	thumbnail?: string;
	/** Link out to the merchant (via a Google redirect). */
	link: string;
	delivery?: string;
}

export interface ShoppingResult {
	query: string;
	products: ShoppingProduct[];
	fetchedAt: number;
}

const SHOPPING_TTL_SECONDS = 6 * 3600; // 6 hours, like currency
const FETCH_TIMEOUT_MS = 15000; // same cap as the Tavily helper
const MAX_PRODUCTS = 10;

interface SerpApiShoppingItem {
	title?: string;
	price?: string;
	extracted_price?: number;
	source?: string;
	rating?: number;
	reviews?: number;
	thumbnail?: string;
	link?: string;
	product_link?: string;
	delivery?: string;
}

interface SerpApiShoppingResponse {
	shopping_results?: SerpApiShoppingItem[];
	error?: string;
}

function normalizeQuery(query: string): string {
	return query.toLowerCase().trim().replace(/\s+/g, " ");
}

async function fetchShopping(
	query: string,
	apiKey: string,
): Promise<ShoppingProduct[] | null> {
	const params = new URLSearchParams({
		engine: "google_shopping",
		q: query,
		api_key: apiKey,
		gl: "us",
		hl: "en",
		num: String(MAX_PRODUCTS),
	});
	try {
		const res = await fetch(`https://serpapi.com/search?${params}`, {
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		});
		if (!res.ok) {
			// Bad key, quota exhausted, or a SerpApi outage — the
			// caller falls back to normal search, so just log it.
			console.error("SerpApi shopping fetch failed", res.status);
			return null;
		}
		const data = (await res.json()) as SerpApiShoppingResponse;
		const items = data?.shopping_results;
		if (!Array.isArray(items) || items.length === 0) return null;
		const products: ShoppingProduct[] = [];
		for (const item of items) {
			const title = (item?.title ?? "").trim();
			const link = (item?.link ?? item?.product_link ?? "").trim();
			if (!title || !link) continue;
			const price = (item?.price ?? "").trim();
			products.push({
				title,
				price,
				extractedPrice:
					typeof item?.extracted_price === "number"
						? item.extracted_price
						: undefined,
				source: (item?.source ?? "").trim() || "Online store",
				rating:
					typeof item?.rating === "number" ? item.rating : undefined,
				reviews:
					typeof item?.reviews === "number" ? item.reviews : undefined,
				thumbnail: (item?.thumbnail ?? "").trim() || undefined,
				link,
				delivery: (item?.delivery ?? "").trim() || undefined,
			});
			if (products.length >= MAX_PRODUCTS) break;
		}
		return products.length > 0 ? products : null;
	} catch (e) {
		console.error("SerpApi shopping fetch failed", e);
		return null;
	}
}

/** Fetch Google Shopping results for a query via SerpApi. Returns
 * null on any failure — no key set, bad key, quota exhausted,
 * empty results, timeout — and the caller falls back to the normal
 * search instead of showing an error. */
export async function getShopping(
	query: string,
): Promise<ShoppingResult | null> {
	const apiKey = (process.env.SERPAPI_API_KEY ?? "").trim();
	if (!apiKey) return null;

	const cacheKey = `os:shopping:${normalizeQuery(query)}`;
	const cached = await cacheGet<ShoppingResult>(cacheKey);
	if (cached) return cached;

	const products = await fetchShopping(query, apiKey);
	if (!products) return null;

	const result: ShoppingResult = {
		query,
		products,
		fetchedAt: Date.now(),
	};
	await cacheSet(cacheKey, result, SHOPPING_TTL_SECONDS);
	return result;
}
