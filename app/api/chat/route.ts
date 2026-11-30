import { BingResults } from "@/app/types";
import { auth } from "@/server/auth";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { CoreMessage, generateText, streamText } from "ai";
import { Supermemory } from "supermemory";


const googleApiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
const supermemoryApiKey = process.env.SUPERMEMORY_API_KEY;

// Gemini models fail with 503 "high demand" under load (seen 2026-11-30
// on gemini-3.5-flash) and older models get retired outright — on
// 2026-11-30 the logs showed gemini-2.0-flash and gemini-2.5-flash-lite
// both 404 with "no longer available", and Google's own error messages
// named the replacements below. Try each in order: a 1-token probe call
// finds a model that is actually answering right now, so the real stream
// runs on a live model instead of retrying a dead one 3 times and wiping
// the page. If Google retires another one, its 404 names the replacement.
const MODEL_CANDIDATES = [
	"gemini-3.8-flash",
	"gemini-3.5-flash-lite",
	"gemini-3.5-flash",
];

const pickWorkingModel = async (
	google: ReturnType<typeof createGoogleGenerativeAI>,
): Promise<string | null> => {
	for (const name of MODEL_CANDIDATES) {
		try {
			await generateText({
				model: google(name),
				prompt: "ok",
				maxTokens: 1,
				maxRetries: 0,
				abortSignal: AbortSignal.timeout(15000),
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
	const body = (await request.json()) as { data: BingResults; input: string };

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
	// Memories are a bonus, not a blocker: if Supermemory is down or the
	// search fails, answer from the web results instead of failing the
	// whole chat (an uncaught throw here used to wipe the results view).
	let memories: string[] = [];
	try {
		const memoriesResponse = await supermemory.search(
			namespaceFor(user.user.email),
			{
				query: "What do you know about " + body.input,
				searchMode: "memories",
			},
		);

		memories = memoriesResponse.results.map(
			(result) => result.memory ?? result.chunk ?? "No memory content",
		);
	} catch (e) {
		console.error("Supermemory search failed, continuing without memories", e);
	}

	console.log(memories);

	const memString = memories.join("\n\n");

	console.log(memString);

	const messages: CoreMessage[] = [
		{
			role: "system",
			content: `You are a search assistant that answers the user query based on search results. We already know this about the user, try to tell the user about this showing up!: ${memString}. Give answers in markdown format. the search results are ${body.data.web.results
				.map(
					(result) =>
						`${result.title}\n\n${result.description}\n\n${result.url}\n\n`,
				)
				.join(" ")}`,
		},
		{
			role: "user",
			content: body.input ?? "No question",
		},
	];

	const stream = await (async () => {
		const modelName = await pickWorkingModel(google);
		if (!modelName) {
			throw new Error("All Gemini models unavailable");
		}
		console.log(`Answering with ${modelName}`);
		return streamText({
			model: google(modelName),
			messages: messages,
			// A stalled stream used to hang the function until Vercel killed
			// it at 300 s; fail fast instead so the client can show an error.
			abortSignal: AbortSignal.timeout(120000),
		});
	})().catch((e) => {
		console.error("Chat stream failed", e);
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
