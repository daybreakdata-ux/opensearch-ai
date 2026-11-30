import { BingResults } from "@/app/types";
import { auth } from "@/server/auth";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { CoreMessage, streamText } from "ai";
import { Supermemory } from "supermemory";

export const runtime = "edge";

const googleApiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
const supermemoryApiKey = process.env.SUPERMEMORY_API_KEY;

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
	const memoriesResponse = await supermemory.search(user.user.email, {
		query: "What do you know about " + body.input,
		searchMode: "memories",
	});

	const memories = memoriesResponse.results.map(
		(result) => result.memory ?? result.chunk ?? "No memory content",
	);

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
