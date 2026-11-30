import { BingResults } from "@/app/types";
import { auth } from "@/server/auth";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { CoreMessage, streamText } from "ai";
import { Supermemory } from "supermemory";


const googleApiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
const supermemoryApiKey = process.env.SUPERMEMORY_API_KEY;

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

	const stream = await streamText({
		model: google("gemini-3.5-flash"),
		messages: messages,
	});

	return stream.toDataStreamResponse();
};
