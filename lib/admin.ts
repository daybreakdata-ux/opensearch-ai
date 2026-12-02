import { kv } from "@vercel/kv";
import { createHash, createHmac, randomBytes } from "crypto";

// Admin center support for Orion (/admin — no link to it anywhere in
// the app; Justin reaches it by typing the URL). Settings live in Vercel
// KV (Upstash Redis) when connected; without KV everything falls back to
// the built-in defaults and the admin page says so instead of pretending
// a save worked. Nothing here ever throws into a user-facing request.

/** True once a Vercel KV store is connected to the project. */
export function kvConfigured(): boolean {
	return Boolean(
		process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN,
	);
}

export interface AdminSettings {
	/** Full system-prompt template. {{MEMORIES}} is replaced with the
	 * relevant-memories block (or nothing when none matched) and
	 * {{RESULTS}} with the current search results. */
	systemPrompt: string;
	/** Gemini models, tried in order by the 1-token probe. */
	modelCandidates: string[];
	/** How long the model probe may take before moving to the next model. */
	probeTimeoutMs: number;
	/** How long the answer stream may run before failing fast. */
	streamTimeoutMs: number;
	/** Whether saved memories are consulted at all. */
	memoryEnabled: boolean;
	/** Minimum Supermemory relevance score (0-1) for a memory to be used. */
	memoryThreshold: number;
	/** Max memories passed to the model. */
	memoryLimit: number;
	/** Tavily results per search. */
	tavilyMaxResults: number;
	/** Tavily search depth. */
	tavilySearchDepth: "basic" | "advanced";
	/** Whether Tavily returns images for source cards. */
	tavilyIncludeImages: boolean;
	/** Steps the thinking animation cycles through while searching. */
	thinkingSteps: string[];
}

export const DEFAULT_SYSTEM_PROMPT = `You are a search assistant. Answer ONLY the user's current question, using the search results below. Give answers in markdown format. Answer with confidence and authority, as if you know the answer. Never hedge with phrases like "based on the search", "according to the results", "the search shows", "based on the sources" or "according to the sources" — state the answer directly, without saying where it came from. Do not mention the user's previous searches or topics unless they are directly relevant to answering this question. When the question is about a specific place or business — its hours, address, phone number, or directions — answer for the nearest one to the user's location, using the search results. Name that location (city, and address if the results give one) and give its specific hours or details. Never answer with a generic "typically" or chain-wide answer when the results list specific locations.

Cite every factual claim with the number of the source that supports it, in square brackets right after the claim — for example, "The capital of France is Paris [1]." Use one number per source; for a claim backed by two sources write [1, 2]. The sources are numbered [1], [2], [3] and so on in the list below. Only cite a source that actually states the claim; never cite a source that doesn't support it, and never invent a citation. If no source supports a claim, do not state it as a fact.

{{LOCATION}}{{MEMORIES}}The search results are {{RESULTS}}`;

export const DEFAULT_SETTINGS: AdminSettings = {
	systemPrompt: DEFAULT_SYSTEM_PROMPT,
	modelCandidates: ["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-3.5-flash"],
	probeTimeoutMs: 15000,
	streamTimeoutMs: 120000,
	memoryEnabled: true,
	memoryThreshold: 0.6,
	memoryLimit: 3,
	tavilyMaxResults: 10,
	// "advanced" (not "basic"): basic search is broad and loose — it
	// returned other people who share a first name instead of the person
	// searched (Justin's 2026-11-30 report: "Justin kernel" came back as
	// Justin Grant / Justin Ekstrom / Justin Kent Clouser). Advanced is
	// more thorough and ranks results that match the whole query higher.
	tavilySearchDepth: "advanced",
	tavilyIncludeImages: true,
	thinkingSteps: [
		"Searching the web for the best sources",
		"Writing your answer",
	],
};

const SETTINGS_KEY = "os:admin:settings";
const PASSWORD_HASH_KEY = "os:admin:passwordHash";
const ERRORS_KEY = "os:admin:errors";
const MAX_ERRORS = 50;

/** Settings merged over the defaults. Defaults when KV is absent. */
export async function getSettings(): Promise<AdminSettings> {
	if (!kvConfigured()) return { ...DEFAULT_SETTINGS };
	try {
		const stored = await kv.get<Partial<AdminSettings>>(SETTINGS_KEY);
		if (!stored || typeof stored !== "object") return { ...DEFAULT_SETTINGS };
		return sanitizeSettings(stored);
	} catch (e) {
		console.error("[admin] getSettings failed, using defaults", e);
		return { ...DEFAULT_SETTINGS };
	}
}

/** Validate + coerce a settings object from the admin UI. */
export function sanitizeSettings(input: Partial<AdminSettings>): AdminSettings {
	const d = DEFAULT_SETTINGS;
	const num = (v: unknown, fallback: number, min: number, max: number) => {
		const n = typeof v === "number" ? v : Number(v);
		if (!Number.isFinite(n)) return fallback;
		return Math.min(max, Math.max(min, n));
	};
	const strList = (v: unknown, fallback: string[]): string[] => {
		if (!Array.isArray(v)) return fallback;
		const list = v.map((x) => String(x).trim()).filter(Boolean);
		return list.length > 0 ? list : fallback;
	};
	return {
		systemPrompt:
			typeof input.systemPrompt === "string" && input.systemPrompt.trim()
				? input.systemPrompt
				: d.systemPrompt,
		modelCandidates: strList(input.modelCandidates, d.modelCandidates),
		probeTimeoutMs: num(input.probeTimeoutMs, d.probeTimeoutMs, 1000, 60000),
		streamTimeoutMs: num(input.streamTimeoutMs, d.streamTimeoutMs, 10000, 300000),
		memoryEnabled:
			typeof input.memoryEnabled === "boolean"
				? input.memoryEnabled
				: d.memoryEnabled,
		memoryThreshold: num(input.memoryThreshold, d.memoryThreshold, 0, 1),
		memoryLimit: num(input.memoryLimit, d.memoryLimit, 0, 10),
		tavilyMaxResults: num(input.tavilyMaxResults, d.tavilyMaxResults, 1, 20),
		tavilySearchDepth:
			input.tavilySearchDepth === "advanced" ? "advanced" : "basic",
		tavilyIncludeImages:
			typeof input.tavilyIncludeImages === "boolean"
				? input.tavilyIncludeImages
				: d.tavilyIncludeImages,
		thinkingSteps: strList(input.thinkingSteps, d.thinkingSteps),
	};
}

/** Persist settings. Returns false when KV is not connected (nothing saved). */
export async function saveSettings(input: Partial<AdminSettings>): Promise<boolean> {
	if (!kvConfigured()) return false;
	try {
		await kv.set(SETTINGS_KEY, sanitizeSettings(input));
		return true;
	} catch (e) {
		console.error("[admin] saveSettings failed", e);
		return false;
	}
}

/** Build the effective system prompt for one chat call.
    The per-search memory lookup was removed 2026-12-02 (Justin's
    decision — it stalled every search for unproven benefit), so there
    is no memories parameter anymore. The {{MEMORIES}} placeholder is
    replaced with nothing; the "Saved memories" viewer still works. */
export function buildSystemPrompt(
	settings: AdminSettings,
	resultsText: string,
	location?: string | null,
): string {
	const locationBlock = location
		? `The user is searching from ${location}. When the results include locally relevant information (people, places, businesses, or services near the user), prioritize and highlight it.\n\n`
		: "";
	let prompt = settings.systemPrompt.replace("{{MEMORIES}}", "");
	if (prompt.includes("{{LOCATION}}")) {
		prompt = prompt.replace("{{LOCATION}}", locationBlock);
	} else if (locationBlock) {
		prompt += `\n\n${locationBlock}`;
	}
	if (prompt.includes("{{RESULTS}}")) {
		prompt = prompt.replace("{{RESULTS}}", resultsText);
	} else {
		prompt += `\n\nThe search results are ${resultsText}`;
	}
	return prompt;
}

// --- Admin password (salted SHA-256, same shape as the Daybreak Builder
// admin page). Stored as `sha256$<salt>$<hex>`. ---

export function hashPassword(password: string): string {
	const salt = randomBytes(16).toString("hex");
	const hash = createHash("sha256")
		.update(`${salt}:${password}`)
		.digest("hex");
	return `sha256$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
	const parts = stored.split("$");
	if (parts.length !== 3 || parts[0] !== "sha256") return false;
	const [, salt, expected] = parts;
	const hash = createHash("sha256")
		.update(`${salt}:${password}`)
		.digest("hex");
	// Constant-time comparison to avoid leaking the hash by timing.
	if (hash.length !== expected.length) return false;
	let diff = 0;
	for (let i = 0; i < hash.length; i++) {
		diff |= hash.charCodeAt(i) ^ expected.charCodeAt(i);
	}
	return diff === 0;
}

/** Password hash: KV first (so it can be changed from the admin UI),
 * then the ADMIN_PASSWORD_HASH env var, else null (no password set). */
export async function getPasswordHash(): Promise<string | null> {
	if (kvConfigured()) {
		try {
			const stored = await kv.get<string>(PASSWORD_HASH_KEY);
			if (typeof stored === "string" && stored) return stored;
		} catch (e) {
			console.error("[admin] getPasswordHash failed", e);
		}
	}
	return process.env.ADMIN_PASSWORD_HASH || null;
}

export async function setPasswordHash(hash: string): Promise<boolean> {
	if (!kvConfigured()) return false;
	try {
		await kv.set(PASSWORD_HASH_KEY, hash);
		return true;
	} catch (e) {
		console.error("[admin] setPasswordHash failed", e);
		return false;
	}
}

// --- Admin sessions (12h HttpOnly cookie, HMAC-signed with the password
// hash — no KV storage needed, so login works even before KV is connected.
// Changing the password invalidates all existing sessions. ---

export const ADMIN_COOKIE = "os_admin_session";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

/** Cookie value for a fresh session. */
export function createSessionValue(passwordHash: string): string {
	const expiry = Date.now() + SESSION_TTL_MS;
	const sig = createHmac("sha256", passwordHash)
		.update(String(expiry))
		.digest("hex");
	return `${expiry}.${sig}`;
}

/** True when the cookie value is a valid, unexpired session. */
export async function verifySessionValue(
	value: string | undefined | null,
): Promise<boolean> {
	if (!value) return false;
	const hash = await getPasswordHash();
	if (!hash) return false;
	const [expiryStr, sig] = value.split(".");
	const expiry = Number(expiryStr);
	if (!expiryStr || !sig || !Number.isFinite(expiry)) return false;
	if (expiry <= Date.now()) return false;
	const expected = createHmac("sha256", hash)
		.update(String(expiry))
		.digest("hex");
	if (sig.length !== expected.length) return false;
	let diff = 0;
	for (let i = 0; i < sig.length; i++) {
		diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
	}
	return diff === 0;
}

// --- Error log + usage stats (KV only; silent no-ops without it) ---

export interface AdminError {
	time: string;
	route: string;
	message: string;
}

export async function logAdminError(route: string, message: string): Promise<void> {
	if (!kvConfigured()) return;
	try {
		const entry: AdminError = {
			time: new Date().toISOString(),
			route,
			message: String(message).slice(0, 500),
		};
		await kv.lpush(ERRORS_KEY, JSON.stringify(entry));
		await kv.ltrim(ERRORS_KEY, 0, MAX_ERRORS - 1);
	} catch (e) {
		console.error("[admin] logAdminError failed", e);
	}
}

export async function getAdminErrors(): Promise<AdminError[]> {
	if (!kvConfigured()) return [];
	try {
		const rows = await kv.lrange<string>(ERRORS_KEY, 0, MAX_ERRORS - 1);
		const out: AdminError[] = [];
		for (const row of rows) {
			try {
				out.push(JSON.parse(row) as AdminError);
			} catch {
				// Skip a corrupt row.
			}
		}
		return out;
	} catch (e) {
		console.error("[admin] getAdminErrors failed", e);
		return [];
	}
}

export async function clearAdminErrors(): Promise<void> {
	if (!kvConfigured()) return;
	try {
		await kv.del(ERRORS_KEY);
	} catch (e) {
		console.error("[admin] clearAdminErrors failed", e);
	}
}

export interface AdminStats {
	searches: number;
	answers: number;
	models: Record<string, number>;
}

export async function incrStat(key: "searches" | "answers" | string): Promise<void> {
	if (!kvConfigured()) return;
	try {
		await kv.incr(`os:admin:stats:${key}`);
	} catch (e) {
		console.error("[admin] incrStat failed", e);
	}
}

export async function getAdminStats(): Promise<AdminStats> {
	const empty: AdminStats = { searches: 0, answers: 0, models: {} };
	if (!kvConfigured()) return empty;
	try {
		const searches = (await kv.get<number>("os:admin:stats:searches")) ?? 0;
		const answers = (await kv.get<number>("os:admin:stats:answers")) ?? 0;
		const models: Record<string, number> = {};
		for (const name of DEFAULT_SETTINGS.modelCandidates) {
			const count =
				(await kv.get<number>(`os:admin:stats:model:${name}`)) ?? 0;
			if (count > 0) models[name] = count;
		}
		return { searches, answers, models };
	} catch (e) {
		console.error("[admin] getAdminStats failed", e);
		return empty;
	}
}
