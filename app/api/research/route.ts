import { createHash, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { runResearch } from "@/lib/research";

// Protected research endpoint for Orion Build. Callers send the shared
// secret in `x-orion-research-secret`; it must match ORION_RESEARCH_SECRET.
// Unconfigured (env var unset) -> 503, wrong/missing secret -> 401.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

// In-memory rate limit: 30 requests/hour per secret. Best-effort on
// serverless (per warm instance), same pattern as the search cache in
// app/actions.ts.
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const rateHits = new Map<string, number[]>();

const hash = (value: string) =>
	createHash("sha256").update(value).digest();

const secretMatches = (provided: string | null, expected: string) => {
	if (!provided) return false;
	// Hash both sides so timingSafeEqual always compares equal lengths.
	return timingSafeEqual(hash(provided), hash(expected));
};

const rateLimited = (key: string) => {
	const now = Date.now();
	const hits = (rateHits.get(key) ?? []).filter(
		(t) => now - t < RATE_WINDOW_MS,
	);
	if (hits.length >= RATE_LIMIT) {
		rateHits.set(key, hits);
		return true;
	}
	hits.push(now);
	rateHits.set(key, hits);
	return false;
};

const cappedString = (value: unknown, max: number): string | undefined =>
	typeof value === "string" && value.trim()
		? value.trim().slice(0, max)
		: undefined;

export const POST = async (request: Request) => {
	const expected = process.env.ORION_RESEARCH_SECRET;
	if (!expected) {
		return NextResponse.json(
			{ ok: false, error: "research endpoint not configured" },
			{ status: 503, headers: NO_STORE },
		);
	}
	if (!secretMatches(request.headers.get("x-orion-research-secret"), expected)) {
		return NextResponse.json(
			{ ok: false, error: "unauthorized" },
			{ status: 401, headers: NO_STORE },
		);
	}
	if (rateLimited(hash(expected).toString("hex"))) {
		return NextResponse.json(
			{ ok: false, error: "rate limit exceeded" },
			{ status: 429, headers: NO_STORE },
		);
	}

	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		return NextResponse.json(
			{ ok: false, error: "invalid JSON body" },
			{ status: 400, headers: NO_STORE },
		);
	}
	if (!body || typeof body !== "object" || Array.isArray(body)) {
		return NextResponse.json(
			{ ok: false, error: "invalid JSON body" },
			{ status: 400, headers: NO_STORE },
		);
	}

	const input = {
		query: cappedString(body.query, 200),
		business: cappedString(body.business, 200),
		location: cappedString(body.location, 120),
		purpose: cappedString(body.purpose, 300),
	};
	if (!input.query && !input.business) {
		return NextResponse.json(
			{ ok: false, error: "query or business is required" },
			{ status: 400, headers: NO_STORE },
		);
	}

	const result = await runResearch(input);
	if (!result) {
		return NextResponse.json(
			{ ok: false, error: "search failed" },
			{ status: 502, headers: NO_STORE },
		);
	}

	return NextResponse.json(
		{
			ok: true,
			brief: result.brief,
			queriesUsed: result.queriesUsed,
			searchedAt: new Date().toISOString(),
		},
		{ headers: NO_STORE },
	);
};
