import { BingResults } from "@/app/types";
import { auth } from "@/server/auth";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import {
	CoreMessage,
	createStreamDataTransformer,
	generateText,
	StreamData,
	StreamingTextResponse,
	type JSONValue,
} from "ai";
import {
	buildSystemPrompt,
	getSettings,
	incrStat,
	logAdminError,
} from "@/lib/admin";
import { getSearchResultsFromMemory } from "@/app/actions";
import { isWeatherQuery } from "@/lib/weather-intent";
import { getWeather, validCoords } from "@/lib/weather";
import { parseCurrencyQuery } from "@/lib/currency-intent";
import { getCurrency } from "@/lib/currency";
import { isAirQualityQuery } from "@/lib/air-quality-intent";
import { getAirQuality, getAirQualityByCoords } from "@/lib/air-quality";
import { isShoppingQuery } from "@/lib/shopping-intent";
import { getShopping } from "@/lib/shopping";
import { extractStore } from "@/lib/store";
import {
	parsePeopleQuery,
	parseReversePhoneQuery,
	parseReverseClarificationReply,
	parsePeopleClarificationReply,
} from "@/lib/people-intent";
import {
	lookupPerson,
	peopleAnswer,
	lookupPhoneNumber,
	reversePhoneAnswer,
	type PeopleSource,
} from "@/lib/people";
import { isApiUrl } from "@/lib/api-source";


const googleApiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;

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


export const POST = async (request: Request): Promise<Response> => {
	const body = (await request.json()) as {
		// One-call pipeline (Justin's 2026-12-02 request, item 2): the
		// client no longer searches first and then calls this route — it
		// calls this route once and the route runs the search itself.
		// `data` is now OPTIONAL: a fresh search omits it and the route
		// searches server-side; a follow-up passes the original search
		// results so the same sources are reused instead of re-searching
		// for a follow-up question.
		data?: BingResults;
		input: string;
		location?: string;
		// Device GPS coordinates (only when the location is GPS-derived —
		// the client sends them so the weather router doesn't have to
		// geocode the label). Validated server-side before use.
		coords?: { lat: number; lon: number };
		// The device's IANA timezone (from the browser — it follows the
		// user's location). The store card reads "today" and "open now"
		// in this zone instead of a hardcoded one.
		timezone?: string;
		messages?: { role: string; content: string }[];
	};

	const user = await auth();

	if (!body.input || !user?.user) {
		return new Response("Invalid request", { status: 400 });
	}

	// Intent router (Justin's 2026-12-03 request, part 1): the search
	// now routes by what the question is. A weather question goes to
	// Open-Meteo (free, no key) and comes back as structured data for
	// the weather card — no Tavily search, no Gemini call, so it's
	// instant. This runs before the Google key check because weather
	// doesn't need Gemini at all. Anything that isn't weather, and any
	// weather fetch that fails, falls through to the normal search
	// below — never an error card for a weather question.
	// Follow-ups (body.data set) never re-route: they're about the
	// current topic, not a new weather question.
	if (!body.data && isWeatherQuery(body.input)) {
		const weather = await getWeather(
			body.input,
			body.location ?? null,
			validCoords(body.coords),
		);
		if (weather) {
			await incrStat("searches");
			// "Both" layout (Justin's 2026-12-04 pick): the weather card
			// carries a compact AQI strip, so attach the air quality
			// for the same spot. A failed AQI fetch just leaves the
			// strip out — the weather card still renders.
			const aq = await getAirQualityByCoords(
				{ lat: weather.location.latitude, lon: weather.location.longitude },
				weather.location.label,
				body.input,
			);
			const weatherWithAq = aq ? { ...weather, airQuality: aq } : weather;
			const streamData = new StreamData();
			streamData.append({
				type: "weather",
				query: body.input,
				data: weatherWithAq,
			} as unknown as JSONValue);
			streamData.close();
			// A one-line summary rides along as the text part (the
			// weather card is what renders; this is a fallback so the
			// stream still carries an answer).
			const summary = `Currently ${Math.round(weather.current.temperature)}°F and ${weather.current.condition.toLowerCase()} in ${weather.location.label}. Feels like ${Math.round(weather.current.feelsLike)}°F.`;
			const textStream = new ReadableStream({
				start(controller) {
					controller.enqueue(new TextEncoder().encode(summary));
					controller.close();
				},
			}).pipeThrough(createStreamDataTransformer());
			return new StreamingTextResponse(textStream, {}, streamData);
		}
		// Weather fetch failed — fall through to the normal search.
	}

	// Intent router part 2 (Justin's 2026-12-04 request): a currency
	// conversion question goes to Frankfurter (free, no key) and comes
	// back as structured data for the currency card — no Tavily search,
	// no Gemini call, so it's instant. Same pattern as weather: runs
	// before the Google key check because currency doesn't need Gemini
	// at all. Anything that isn't currency, and any currency fetch
	// that fails, falls through to the normal search below — never an
	// error card for a currency question. Follow-ups (body.data set)
	// never re-route: they're about the current topic, not a new
	// currency question.
	if (!body.data) {
		const parsed = parseCurrencyQuery(body.input);
		if (parsed) {
			const currency = await getCurrency(
				body.input,
				parsed.amount,
				parsed.from,
				parsed.to,
			);
			if (currency) {
				await incrStat("searches");
				const streamData = new StreamData();
				streamData.append({
					type: "currency",
					query: body.input,
					data: currency,
				} as unknown as JSONValue);
				streamData.close();
				// A one-line summary rides along as the text part (the
				// currency card is what renders; this is a fallback so
				// the stream still carries an answer).
				const summary = `${currency.amount.toLocaleString("en-US")} ${currency.from} = ${currency.converted.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${currency.to} (rate as of ${currency.date}).`;
				const textStream = new ReadableStream({
					start(controller) {
						controller.enqueue(new TextEncoder().encode(summary));
						controller.close();
					},
				}).pipeThrough(createStreamDataTransformer());
				return new StreamingTextResponse(textStream, {}, streamData);
			}
			// Currency fetch failed — fall through to the normal search.
		}
	}

	// Intent router part 3 (Justin's 2026-12-04 request): an
	// air-quality question goes to the Open-Meteo Air Quality API
	// (free, no key) and comes back as structured data for the
	// air-quality card — no Tavily search, no Gemini call, so it's
	// instant. Same pattern as weather and currency: runs before the
	// Google key check because air quality doesn't need Gemini at all.
	// Anything that isn't air quality, and any air-quality fetch that
	// fails, falls through to the normal search below — never an error
	// card for an air-quality question. Follow-ups (body.data set)
	// never re-route: they're about the current topic, not a new
	// air-quality question.
	if (!body.data && isAirQualityQuery(body.input)) {
		const aq = await getAirQuality(
			body.input,
			body.location ?? null,
			validCoords(body.coords),
		);
		if (aq) {
			await incrStat("searches");
			const streamData = new StreamData();
			streamData.append({
				type: "airquality",
				query: body.input,
				data: aq,
			} as unknown as JSONValue);
			streamData.close();
			// A one-line summary rides along as the text part (the
			// air-quality card is what renders; this is a fallback so
			// the stream still carries an answer).
			const summary = `Air quality in ${aq.location.label} is US AQI ${aq.current.usAqi}.`;
			const textStream = new ReadableStream({
				start(controller) {
					controller.enqueue(new TextEncoder().encode(summary));
					controller.close();
				},
			}).pipeThrough(createStreamDataTransformer());
			return new StreamingTextResponse(textStream, {}, streamData);
		}
		// Air-quality fetch failed — fall through to the normal search.
	}

	// Deterministic directory-lookup answer (people + reverse
	// phone): sources ride along in the usual shape so citations
	// and the Sources list work unchanged. `sourcesQuery` is the
	// query the client is showing results for — on a follow-up
	// that's the original search, so the client swaps these
	// sources in instead of resolving citations against the old
	// search's sources.
	const directoryAnswer = async (
		sources: PeopleSource[],
		answerText: string,
		sourcesQuery: string,
	) => {
		await incrStat("searches");
		const results = sources.map((s) => {
			let hostname = "";
			try {
				hostname = new URL(s.url).hostname;
			} catch {
				// UI falls back gracefully
			}
			return {
				title: s.title,
				url: s.url,
				description: s.description,
				is_source_local: false,
				is_source_both: false,
				isApi: isApiUrl(s.url),
				language: "en",
				family_friendly: true,
				type: "search",
				subtype: "web",
				profile: {
					name: hostname,
					url: s.url,
					long_name: hostname,
					img: "",
				},
				meta_url: {
					scheme: "https",
					netloc: hostname,
					hostname,
					favicon: "",
					path: "",
				},
			};
		});
		const streamData = new StreamData();
		streamData.append({
			type: "sources",
			query: sourcesQuery,
			results: {
				query: { original: sourcesQuery },
				mixed: { type: "mixed", main: [], top: [], side: [] },
				type: "search",
				web: { type: "web", results, family_friendly: true },
			},
		} as unknown as JSONValue);
		streamData.close();
		const textStream = new ReadableStream({
			start(controller) {
				controller.enqueue(new TextEncoder().encode(answerText));
				controller.close();
			},
		}).pipeThrough(createStreamDataTransformer());
		return new StreamingTextResponse(textStream, {}, streamData);
	};

	// Intent router part 6 (Justin's 2026-12-31 request): reverse
	// phone lookup. A bare number ("7655134749"), "who is
	// 765-513-4749", and the follow-up "Who's phone number is it"
	// after a number search deep-search public directories for
	// who the number is listed to (lib/people.ts) — never the
	// "I do not have access to private personal data" deflection.
	// Unlike the other routers this DOES run on follow-ups
	// (body.data set): the follow-up is exactly where it failed.
	// The number for a follow-up comes from the conversation the
	// client sends (body.messages).
	{
		const priorUserMessages = Array.isArray(body.messages)
			? body.messages
					.filter(
						(m) => m && m.role === "user" && typeof m.content === "string",
					)
					.map((m) => m.content)
			: [];
		const priorMessages = Array.isArray(body.messages)
			? body.messages.filter(
					(m) =>
						m &&
						(m.role === "user" || m.role === "assistant") &&
						typeof m.content === "string",
				)
			: [];
		// Clarification reply (Justin, 2027-01-01): when listings
		// conflicted, Orion asked which one matches; a short reply
		// ("2", "Muncie") resolves that record instead of falling
		// through to generic chat. Checked before a fresh lookup.
		const reverseQuery =
			parseReverseClarificationReply(body.input, priorMessages) ??
			parseReversePhoneQuery(body.input, priorUserMessages);
		if (reverseQuery) {
			const reverse = await lookupPhoneNumber(reverseQuery).catch(
				() => null,
			);
			if (reverse) {
				const sourcesQuery = body.data
					? (priorUserMessages[0] ?? body.input)
					: body.input;
				return directoryAnswer(
					reverse.sources,
					reversePhoneAnswer(reverse),
					sourcesQuery,
				);
			}
		}
	}

	// Intent router part 5 (Justin's 2026-12-26 request): a
	// people/contact lookup ("what is earl royce of greentown
	// Indianas phone number") deep-searches public people-search and
	// directory sources itself (lib/people.ts) and answers with the
	// publicly listed number — never a deflection to go check
	// Whitepages/Spokeo yourself. Deterministic answer, no Gemini
	// call. Any failure falls through to normal search.
	// Follow-ups never re-route — except a clarification reply to
	// a conflicting-listings question Orion just asked, which
	// resolves the record (Justin, 2027-01-01).
	{
		const priorMessages = Array.isArray(body.messages)
			? body.messages.filter(
					(m) =>
						m &&
						(m.role === "user" || m.role === "assistant") &&
						typeof m.content === "string",
				)
			: [];
		const clarifyQuery = parsePeopleClarificationReply(
			body.input,
			priorMessages,
		);
		const peopleQuery =
			clarifyQuery ?? (!body.data ? parsePeopleQuery(body.input) : null);
		if (peopleQuery) {
			const people = await lookupPerson(peopleQuery).catch(() => null);
			if (people)
				return directoryAnswer(
					people.sources,
					peopleAnswer(people),
					clarifyQuery && body.data
						? (priorMessages.find((m) => m.role === "user")?.content ??
							body.input)
						: body.input,
				);
		}
	}

	// Intent router part 4 (Justin's 2026-12-06 request): a shopping
	// question goes to SerpApi Google Shopping and comes back as
	// structured data for the shopping card — no Tavily search, no
	// Gemini call, so it's instant. Same pattern as weather, currency
	// and air quality: runs before the Google key check because
	// shopping doesn't need Gemini at all. Anything that isn't
	// shopping, and any shopping fetch that fails (no key, bad key,
	// quota exhausted, empty results), falls through to the normal
	// search below — never an error card for a shopping question.
	// Follow-ups (body.data set) never re-route: they're about the
	// current topic, not a new shopping question. Ordered after
	// air quality and before the store card, so a product search
	// ("Lego sets at Walmart") hits shopping, not the store card.
	if (!body.data && isShoppingQuery(body.input)) {
		const shopping = await getShopping(body.input);
		if (shopping) {
			await incrStat("searches");
			const streamData = new StreamData();
			streamData.append({
				type: "shopping",
				query: body.input,
				data: shopping,
			} as unknown as JSONValue);
			streamData.close();
			// A one-line summary rides along as the text part (the
			// shopping card is what renders; this is a fallback so
			// the stream still carries an answer).
			const summary = `${shopping.products.length} product${shopping.products.length === 1 ? "" : "s"} for "${shopping.query}".`;
			const textStream = new ReadableStream({
				start(controller) {
					controller.enqueue(new TextEncoder().encode(summary));
					controller.close();
				},
			}).pipeThrough(createStreamDataTransformer());
			return new StreamingTextResponse(textStream, {}, streamData);
		}
		// Shopping fetch failed — fall through to the normal search.
	}

	if (!googleApiKey) {
		console.error("Missing API keys:", {
			googleApiKey: !!googleApiKey,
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

	// Memory lookup REMOVED (Justin's 2026-12-02 decision): the per-search
	// Supermemory lookup ran on every search and stalled the answer on
	// "Checking your saved memories..." for up to 5 s, for a benefit that
	// was never confirmed in a result. The "Saved memories" viewer/modal
	// still works (app/actions.ts) — only the automatic per-search
	// lookup (and the auto-save of each query) is gone. The answer now
	// comes straight from the web results.

	// Fresh search: run Tavily here (cached for 1 h for repeat questions
	// — see app/actions.ts). Follow-up: reuse the results the client
	// passed, so the answer stays about the same sources.
	let searchResults: BingResults | null = body.data ?? null;
	const ranFreshSearch = !searchResults;
	// Per-step timing (Justin's 2026-12-04 request): a slow search
	// needs to say WHERE the seconds went — Tavily, Gemini, or both.
	// Logged with a [timing] prefix so it can be grepped in the
	// Vercel logs. A follow-up reuses results, so its search time is
	// ~0 and the answer time is the whole story.
	const searchStart = Date.now();
	if (!searchResults) {
		searchResults = await getSearchResultsFromMemory(
			body.input,
			user,
			body.location ?? null,
		);
	}
	const searchMs = Date.now() - searchStart;
	if (!searchResults) {
		void logAdminError("chat", "Tavily search returned nothing");
		return new Response(
			"The search didn't return any results. Please try again in a moment.",
			{ status: 502 },
		);
	}

	// Store card (Justin's 2026-12-04 request): a store search renders
	// a Google-style card instead of a full AI answer. The card is
	// built from the Tavily results we already have (lib/store.ts,
	// best-effort, no Places API, no billing) — only when the results
	// yield a real local store (address + phone/hours). Anything else,
	// and any extraction that finds nothing, falls through to the
	// normal search + Gemini answer below. Follow-ups (body.data set)
	// never re-route. Skipping Gemini makes a store search fast, and
	// the card is the whole answer — no AI paragraph.
	if (!body.data) {
		const store = extractStore(
			body.input,
			searchResults.web.results,
			body.location ?? searchResults.location ?? null,
			body.timezone ?? null,
		);
		if (store) {
			await incrStat("searches");
			const streamData = new StreamData();
			streamData.append({
				type: "store",
				query: body.input,
				data: store,
			} as unknown as JSONValue);
			streamData.close();
			// A one-line summary rides along as the text part (the
			// store card is what renders; this is a fallback so the
			// stream still carries an answer).
			const summary = `${store.name}${store.address ? `, ${store.address}` : ""}${store.hours ? ` — ${store.hours}` : ""}.`;
			const textStream = new ReadableStream({
				start(controller) {
					controller.enqueue(new TextEncoder().encode(summary));
					controller.close();
				},
			}).pipeThrough(createStreamDataTransformer());
			return new StreamingTextResponse(textStream, {}, streamData);
		}
		// No store found — fall through to the normal search answer.
	}

	// Sources are numbered [1], [2], ... so the model can cite them and
	// the client can render each citation as a source chip (Justin's
	// 2026-12-02 request). The number is the index into
	// searchResults.web.results, which the client uses to look the
	// source up.
	const resultsText = searchResults.web.results
		.map(
			(result, i) =>
				`[${i + 1}] ${result.title}\n${result.description}\n${result.url}`,
		)
		.join("\n\n");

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
				resultsText,
				body.location ?? searchResults.location ?? null,
			),
		},
		...history,
	];

	let answer: { text: string; modelName: string } | null = null;
	const answerStart = Date.now();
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
	const answerMs = Date.now() - answerStart;

	if (!answer) {
		void logAdminError("chat", "All Gemini models unavailable");
		return new Response(
			"The answer service is busy right now. Please try again in a moment.",
			{ status: 503 },
		);
	}

	console.log(`Answering with ${answer.modelName}`);
	// Per-step timing (Justin's 2026-12-04 request): the split that
	// explains a slow search — how much was Tavily, how much was
	// Gemini. Grep the Vercel logs for [timing].
	console.log(
		`[timing] "${body.input}" search=${searchMs}ms answer=${answerMs}ms total=${searchMs + answerMs}ms model=${answer.modelName} freshSearch=${ranFreshSearch}`,
	);
	await incrStat("answers");
	await incrStat(`model:${answer.modelName}`);

	// Data-protocol stream (ai SDK v3): the client useChat runs WITHOUT
	// streamProtocol "text" now, so it parses stream parts. The sources
	// ride along as a data part (only on a fresh search — a follow-up
	// reuses results the client already has), then the answer text as a
	// text part. The answer is still generated whole via generateText
	// (per-model fallback), not token-by-token — one whole text part.
	const streamData = new StreamData();
	if (ranFreshSearch) {
		// BingResults has no index signature, so it isn't a JSONValue
		// as far as TypeScript is concerned — but it IS plain JSON data
		// (built from the Tavily JSON response), so the cast is safe.
		streamData.append({
			type: "sources",
			query: body.input,
			results: searchResults,
		} as unknown as JSONValue);
	}
	streamData.close();
	const textStream = new ReadableStream({
		start(controller) {
			controller.enqueue(new TextEncoder().encode(answer.text));
			controller.close();
		},
	}).pipeThrough(createStreamDataTransformer());
	return new StreamingTextResponse(textStream, {}, streamData);
};
