import { BingResults } from "@/app/types";
import { auth } from "@/server/auth";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { CoreMessage, generateText, streamText } from "ai";
import { Supermemory } from "supermemory";
import {
	buildSystemPrompt,
	getSettings,
	incrStat,
	logAdminError,
} from "@/lib/admin";


const googleApiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
const supermemoryApiKey = process.env.SUPERMEMORY_API_KEY;

// Gemini models fail with 503 "high demand" under load (seen 2026-11-30
// on gemini-3.5-flash) and older models get retired outright — on
// 2026-11-30 the logs showed gemini-2.0-flash and gemini-2.5-flash-lite
// both 404 with "no longer available", and Google's own error messages
// named the replacements. Try each in order: a 1-token probe call finds a
// model that is actually answering right now, so the real stream runs on
// a live model instead of retrying a dead one 3 times and wiping the page.
// If Google retires another one, its 404 names the replacement.
// The candidate list and timeouts come from the admin center (/admin);
// the defaults below are only the fallback when KV is not connected.
const pickWorkingModel = async (
	google: ReturnType<typeof createGoogleGenerativeAI>,
	candidates: string[],
	probeTimeoutMs: number,
): Promise<string | null> => {
	for (const name of candidates) {
		try {
			await generateText({
				model: google(name),
				prompt: "ok",
				maxTokens: 1,
				maxRetries: 0,
				abortSignal: AbortSignal.timeout(probeTimeoutMs),
			});
			return name;
		} catch (e) {
			console.error(`Model ${name} unavailable, trying next`, e);
		}
	}
	return null;
};


// Same sanitizer as namespaceFor in app/actions.ts — v5 namespaces must
// match /^[a-zA-Z0-9_:-]+$/, so a raw email (with @ and .) is rejected.
// Keep the two in sync: memories are stored under this namespace.
const namespaceFor = (email: string) =>
	email.replace(/[^a-zA-Z0-9_:-]/g, "-");

export const POST = async (request: Request): Promise<Response> => {
	const body = (await request.json()) as {
		data: BingResults;
		input: string;
		location?: string;
		messages?: { role: string; content: string }[];
	};

	const user = await auth();

	if (!body.data || !body.input || !user?.user) {
		return new Response("Invalid request", { status: 400 });
	}

	if (!googleApiKey || !supermemoryApiKey) {
		console.error("Missing API keys:", {
			googleApiKey: !!googleApiKey,
			supermemoryApiKey: !!supermemoryApiKey,
		});
		return new Response("Missing API keys", { status: 500 });
	}

	if (!user?.user?.email) {
		return new Response("User email is required", { status: 400 });
	}

	const settings = await getSettings();
	await incrStat("searches");

	const google = createGoogleGenerativeAI({
		apiKey: googleApiKey,
	});

	const supermemory = new Supermemory({
		apiKey: supermemoryApiKey,
	});

	// v5 search: namespace-first, one options object. searchMode "memories"
	// keeps the old behaviour (learned context only, no source chunks).
	// Each result carries `memory` (learned fact) and/or `chunk` (source
	// passage) as plain strings.
	// Relevance gate (Justin's 2026-11-30 feedback: old searches kept
	// showing up in every new answer): v5's default threshold is 0.3,
	// which recalls loosely related memories — past queries about other
	// topics leaked into unrelated answers. The admin-center threshold
	// (default 0.6, the old v4 default) only returns memories genuinely
	// about the current question. The system prompt (also editable in the
	// admin center) only includes a memory section when something
	// relevant actually came back — otherwise the model answers only the
	// current question from the current search results and never mentions
	// previous searches.
	// Memories are a bonus, not a blocker: if Supermemory is down or the
	// search fails, answer from the web results instead of failing the
	// whole chat (an uncaught throw here used to wipe the results view).
	let memories: string[] = [];
	if (settings.memoryEnabled) {
		try {
			const memoriesResponse = await supermemory.search(
				namespaceFor(user.user.email),
				{
					query: body.input,
					searchMode: "memories",
					threshold: settings.memoryThreshold,
					limit: settings.memoryLimit,
				},
			);

			memories = memoriesResponse.results.map(
				(result) => result.memory ?? result.chunk ?? "No memory content",
			);
		} catch (e) {
			console.error("Supermemory search failed, continuing without memories", e);
		}
	}

	console.log(memories);

	const resultsText = body.data.web.results
		.map(
			(result) =>
				`${result.title}\n\n${result.description}\n\n${result.url}\n\n`,
		)
		.join(" ");

	// Follow-ups (Justin's 2026-11-30 request): the client sends the full
	// conversation with a follow-up question. Use it when present, so the
	// model answers in context; otherwise answer the single question.
	// History is capped and sanitised to user/assistant roles only, and
	// the current question is always the last message.
	const history: CoreMessage[] = Array.isArray(body.messages)
		? body.messages
				.filter(
					(m) =>
						m &&
						(m.role === "user" || m.role === "assistant") &&
						typeof m.content === "string",
				)
				.slice(-10)
				.map((m) => ({
					role: m.role as "user" | "assistant",
					content: m.content,
				}))
		: [];
	if (
		history.length === 0 ||
		history[history.length - 1]?.content !== body.input
	) {
		history.push({
			role: "user",
			content: body.input ?? "No question",
		});
	}

	const messages: CoreMessage[] = [
		{
			role: "system",
			content: buildSystemPrompt(
				settings,
				memories,
				resultsText,
				body.location ?? body.data.location ?? null,
			),
		},
		...history,
	];

	const stream = await (async () => {
		const modelName = await pickWorkingModel(
			google,
			settings.modelCandidates,
			settings.probeTimeoutMs,
		);
		if (!modelName) {
			throw new Error("All Gemini models unavailable");
		}
		console.log(`Answering with ${modelName}`);
		await incrStat("answers");
		await incrStat(`model:${modelName}`);
		return streamText({
			model: google(modelName),
			messages: messages,
			// A stalled stream used to hang the function until Vercel killed
			// it at 300 s; fail fast instead so the client can show an error.
			abortSignal: AbortSignal.timeout(settings.streamTimeoutMs),
		});
	})().catch((e) => {
		console.error("Chat stream failed", e);
		void logAdminError("chat", e instanceof Error ? e.message : String(e));
		return null;
	});

	if (!stream) {
		return new Response(
			"The answer service is busy right now. Please try again in a moment.",
			{ status: 503 },
		);
	}

	return stream.toDataStreamResponse();
};
