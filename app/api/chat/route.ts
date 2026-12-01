import { BingResults } from "@/app/types";
import { auth } from "@/server/auth";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { CoreMessage, generateText, StreamingTextResponse } from "ai";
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
// on gemini-3.8-flash) and older models get retired outright — on
// 2026-11-30 the logs showed gemini-2.0-flash and gemini-2.5-flash-lite
// both 404 with "no longer available", and Google's own error messages
// named the replacements. A 1-token probe can pass while the real call
// 503s, and the SDK's default retries then re-ran the dead model for
// ~48 s while the user stared at a spinner (the Walmart search,
// 2026-11-30 20:00 EST). So there is no probe and no stream retry: do
// the real answer call per model, with maxRetries 0 and a per-model
// timeout, and fall back to the next model on failure. If Google retires
// another one, its 404 names the replacement.
// The candidate list and timeouts come from the admin center (/admin);
// the defaults below are only the fallback when KV is not connected.
const answerWithFallback = async (
	google: ReturnType<typeof createGoogleGenerativeAI>,
	candidates: string[],
	messages: CoreMessage[],
	timeoutMs: number,
): Promise<{ text: string; modelName: string } | null> => {
	for (const name of candidates) {
		try {
			const result = await generateText({
				model: google(name),
				messages,
				maxRetries: 0,
				abortSignal: AbortSignal.timeout(timeoutMs),
			});
			return { text: result.text, modelName: name };
		} catch (e) {
			console.error(`Model ${name} failed, trying next`, e);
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
	// They also must not stall the answer: the lookup is raced against a
	// 5 s timer (Justin's 2026-11-30 choice), so a slow memory service
	// can never leave the answer sitting on "Checking your saved
	// memories..." — it just answers from the web results instead.
	let memories: string[] = [];
	if (settings.memoryEnabled) {
		try {
			const memoriesResponse = await Promise.race([
				supermemory.search(namespaceFor(user.user.email), {
					query: body.input,
					searchMode: "memories",
					threshold: settings.memoryThreshold,
					limit: settings.memoryLimit,
				}),
				new Promise<null>((resolve) =>
					setTimeout(() => resolve(null), 5000),
				),
			]);

			if (memoriesResponse) {
				memories = memoriesResponse.results.map(
					(result) => result.memory ?? result.chunk ?? "No memory content",
				);
			}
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

	let answer: { text: string; modelName: string } | null = null;
	try {
		answer = await answerWithFallback(
			google,
			settings.modelCandidates,
			messages,
			// Fail fast per model: a hung model must not eat the whole
			// function budget before the next one is tried.
			Math.min(settings.streamTimeoutMs, 60000),
		);
	} catch (e) {
		console.error("Chat answer failed", e);
		void logAdminError("chat", e instanceof Error ? e.message : String(e));
	}

	if (!answer) {
		void logAdminError("chat", "All Gemini models unavailable");
		return new Response(
			"The answer service is busy right now. Please try again in a moment.",
			{ status: 503 },
		);
	}

	console.log(`Answering with ${answer.modelName}`);
	await incrStat("answers");
	await incrStat(`model:${answer.modelName}`);

	// Plain-text stream (the client uses streamProtocol "text"): the
	// answer arrives whole instead of token by token, but it arrives —
	// a failed model now falls back to the next one instead of hanging.
	const stream = new ReadableStream({
		start(controller) {
			controller.enqueue(new TextEncoder().encode(answer.text));
			controller.close();
		},
	});
	return new StreamingTextResponse(stream);
};
