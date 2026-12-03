// Shared cache (Justin's 2026-12-03 request, weather router): Vercel KV
// (Upstash Redis) when the env vars are present, an in-memory Map
// otherwise. The KV path is shared across all serverless instances and
// survives cold starts; the in-memory path only helps while one
// instance is warm — same best-effort caveat as the existing search
// cache in app/actions.ts. The code picks KV up automatically the
// moment the env vars exist; no code change is needed when Justin
// connects KV. Failures are never cached, and a KV error falls back to
// memory instead of failing the request.
import { kv } from "@vercel/kv";
import { kvConfigured } from "@/lib/admin";

const memoryCache = new Map<
	string,
	{ value: unknown; expiresAt: number }
>();
const MEMORY_MAX = 200;

export async function cacheGet<T>(key: string): Promise<T | null> {
	if (kvConfigured()) {
		try {
			const v = await kv.get<T>(key);
			return v ?? null;
		} catch (e) {
			console.error("[cache] KV get failed, using memory", e);
		}
	}
	const entry = memoryCache.get(key);
	if (!entry) return null;
	if (Date.now() > entry.expiresAt) {
		memoryCache.delete(key);
		return null;
	}
	return entry.value as T;
}

export async function cacheSet<T>(
	key: string,
	value: T,
	ttlSeconds: number,
): Promise<void> {
	if (kvConfigured()) {
		try {
			await kv.set(key, value, { ex: ttlSeconds });
			return;
		} catch (e) {
			console.error("[cache] KV set failed, using memory", e);
		}
	}
	memoryCache.set(key, {
		value,
		expiresAt: Date.now() + ttlSeconds * 1000,
	});
	if (memoryCache.size > MEMORY_MAX) {
		const oldest = memoryCache.keys().next().value;
		if (oldest !== undefined) memoryCache.delete(oldest);
	}
}
