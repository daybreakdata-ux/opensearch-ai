// Currency data for the intent router (Justin's 2026-12-04 request,
// part 2): Frankfurter v2, free with no API key and no account — no
// quotas, no monthly or daily caps (verified live 2026-12-04).
// One rate per currency pair, converted in code (Frankfurter has no
// conversion endpoint). Rates are daily reference fixings from
// central banks, NOT live market quotes — the card says so, and the
// rate date rides along so the user sees which day's fixing it is.
// Short cache (6 h, keyed by pair — a fixing doesn't change
// intraday); failures are never cached and the caller falls back to
// the normal Tavily + Gemini search.
//
// This is structured data for the currency card, NOT a cited search
// source — the same distinction as the weather card (Open-Meteo) and
// the TMDB card. The Dec 2 "never cite an API" rule (isApiUrl in
// app/actions.ts) applies to Tavily results the model cites; this
// route bypasses Tavily entirely, so no API ever appears as a source.
import { cacheGet, cacheSet } from "./kv-cache";
import { currencyName } from "./currency-intent";

export interface CurrencyResult {
	query: string;
	amount: number;
	from: string; // ISO code, e.g. "USD"
	to: string; // ISO code, e.g. "EUR"
	fromName: string;
	toName: string;
	/** amount * rate, in the target currency. */
	converted: number;
	/** 1 unit of FROM buys this many units of TO. */
	rate: number;
	/** 1 unit of TO buys this many units of FROM. */
	inverseRate: number;
	/** The fixing's date, e.g. "2026-12-04" (Frankfurter's rate date). */
	date: string;
	fetchedAt: number;
}

const CURRENCY_TTL_SECONDS = 6 * 3600; // 6 hours — a daily fixing
const FETCH_TIMEOUT_MS = 10000;

interface FrankfurterRateResponse {
	rate?: number;
	date?: string;
	status?: number;
	message?: string;
}

async function fetchRate(
	from: string,
	to: string,
): Promise<{ rate: number; date: string } | null> {
	try {
		const res = await fetch(
			`https://api.frankfurter.dev/v2/rate/${encodeURIComponent(from.toLowerCase())}/${encodeURIComponent(to.toLowerCase())}`,
			{ signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) },
		);
		if (!res.ok) {
			console.error("Frankfurter fetch failed", res.status);
			return null;
		}
		const data = (await res.json()) as FrankfurterRateResponse;
		if (typeof data?.rate !== "number" || typeof data?.date !== "string") {
			return null;
		}
		return { rate: data.rate, date: data.date };
	} catch (e) {
		console.error("Frankfurter fetch failed", e);
		return null;
	}
}

/** Convert an amount from one currency to another via Frankfurter's
 * daily reference rate. Returns null on any failure — the caller
 * falls back to the normal search instead of showing an error. The
 * rate (not the converted amount) is what gets cached, so any amount
 * for the same pair reuses it. */
export async function getCurrency(
	query: string,
	amount: number,
	from: string,
	to: string,
): Promise<CurrencyResult | null> {
	const fromCode = from.toUpperCase();
	const toCode = to.toUpperCase();
	if (fromCode === toCode) return null;

	const cacheKey = `os:currency:${fromCode}:${toCode}`;
	const cached = await cacheGet<{ rate: number; date: string }>(cacheKey);
	let rateData = cached;
	if (!rateData) {
		rateData = await fetchRate(fromCode, toCode);
		if (!rateData) return null;
		await cacheSet(cacheKey, rateData, CURRENCY_TTL_SECONDS);
	}

	return {
		query,
		amount,
		from: fromCode,
		to: toCode,
		fromName: currencyName(fromCode),
		toName: currencyName(toCode),
		converted: amount * rateData.rate,
		rate: rateData.rate,
		inverseRate: 1 / rateData.rate,
		date: rateData.date,
		fetchedAt: Date.now(),
	};
}
