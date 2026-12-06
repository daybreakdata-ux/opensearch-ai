// Shopping data for the intent router (Justin's 2026-12-06 request,
// part 4): SerpApi Google Shopping, free 250 searches/month with
// no card (verified 2026-12-06). One search per shopping query,
// cached 6 h per query (like currency) so repeat questions don't
// burn the quota. Failures are never cached and the caller falls
// back to the normal Tavily + Gemini search.
//
// When the query names a store with its own SerpApi engine, that
// engine is used instead of Google Shopping — Google Shopping
// doesn't filter by merchant, so "Lego sets at Walmart" came back
// all eBay and parts sellers (Justin's 2026-12-06 report). The
// Walmart engine (verified from SerpApi's own article, 2026-12-06)
// searches walmart.com directly and returns real Walmart listings
// with direct walmart.com links. Only Walmart has a mapped engine
// so far; every other store still uses Google Shopping, with the
// merchant shown on each tile.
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
import { findStore, stripStore } from "./shopping-intent";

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
	/** Which SerpApi engine produced these products. */
	engine: "google_shopping" | "walmart";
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

// Stores with their own SerpApi engine. Only Walmart so far —
// verified from SerpApi's own Walmart article (2026-12-06), which
// shows organic_results with title, thumbnail, rating, reviews,
// seller_name, fulfillment_badges, primary_offer.offer_price (a
// number) and product_page_url (a direct walmart.com link). Other
// stores use Google Shopping.
const STORE_ENGINES: Record<string, "walmart"> = {
	walmart: "walmart",
};

interface SerpApiWalmartItem {
	title?: string;
	thumbnail?: string;
	rating?: number;
	reviews?: number;
	seller_name?: string;
	fulfillment_badges?: string[];
	two_day_shipping?: boolean;
	primary_offer?: { offer_price?: number };
	product_page_url?: string;
	link?: string;
}

interface SerpApiWalmartResponse {
	organic_results?: SerpApiWalmartItem[];
	error?: string;
}

function formatUsd(value: number): string {
	return value.toLocaleString("en-US", {
		style: "currency",
		currency: "USD",
	});
}

async function fetchWalmart(
	productQuery: string,
	apiKey: string,
): Promise<ShoppingProduct[] | null> {
	// The Walmart engine takes `query`, not `q` (unlike Google
	// Shopping), and searches walmart.com directly.
	const params = new URLSearchParams({
		engine: "walmart",
		query: productQuery,
		api_key: apiKey,
		sort: "best_match",
	});
	try {
		const res = await fetch(`https://serpapi.com/search?${params}`, {
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		});
		if (!res.ok) {
			console.error("SerpApi Walmart fetch failed", res.status);
			return null;
		}
		const data = (await res.json()) as SerpApiWalmartResponse;
		const items = data?.organic_results;
		if (!Array.isArray(items) || items.length === 0) return null;
		const products: ShoppingProduct[] = [];
		for (const item of items) {
			const title = (item?.title ?? "").trim();
			const link = (item?.product_page_url ?? item?.link ?? "").trim();
			if (!title || !link) continue;
			const offerPrice = item?.primary_offer?.offer_price;
			const badges = Array.isArray(item?.fulfillment_badges)
				? item.fulfillment_badges.filter(Boolean)
				: [];
			products.push({
				title,
				price:
					typeof offerPrice === "number"
						? formatUsd(offerPrice)
						: "",
				extractedPrice:
					typeof offerPrice === "number" ? offerPrice : undefined,
				source: (item?.seller_name ?? "").trim() || "Walmart",
				rating:
					typeof item?.rating === "number" ? item.rating : undefined,
				reviews:
					typeof item?.reviews === "number" ? item.reviews : undefined,
				thumbnail: (item?.thumbnail ?? "").trim() || undefined,
				link,
				delivery:
					badges.length > 0
						? badges.join(" · ")
						: item?.two_day_shipping
							? "Two-day shipping"
							: undefined,
			});
			if (products.length >= MAX_PRODUCTS) break;
		}
		return products.length > 0 ? products : null;
	} catch (e) {
		console.error("SerpApi Walmart fetch failed", e);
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

	// A named store with its own engine gets that engine and the
	// product part of the query ("Lego sets at Walmart" -> the
	// Walmart engine, query "Lego sets"). Everything else gets
	// Google Shopping with the full query.
	const store = findStore(query);
	const engine: ShoppingResult["engine"] =
		store && STORE_ENGINES[store] ? STORE_ENGINES[store] : "google_shopping";
	const searchQuery = engine === "walmart" ? stripStore(query) : query;
	if (!searchQuery) return null;

	const cacheKey = `os:shopping:${engine}:${normalizeQuery(query)}`;
	const cached = await cacheGet<ShoppingResult>(cacheKey);
	if (cached) return cached;

	const products =
		engine === "walmart"
			? await fetchWalmart(searchQuery, apiKey)
			: await fetchShopping(searchQuery, apiKey);
	if (!products) return null;

	const result: ShoppingResult = {
		query,
		engine,
		products,
		fetchedAt: Date.now(),
	};
	await cacheSet(cacheKey, result, SHOPPING_TTL_SECONDS);
	return result;
}
