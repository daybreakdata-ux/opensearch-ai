/* eslint-disable @next/next/no-img-element */
import { useState } from "react";
import {
	Credenza,
	CredenzaContent,
	CredenzaDescription,
	CredenzaHeader,
	CredenzaTitle,
	CredenzaTrigger,
} from "@/components/ui/credenza";
import DOMPurify from "dompurify";
import { isApiResult } from "@/lib/api-source";

// A source thumbnail that quietly disappears when its URL is broken
// instead of showing a broken-image icon (Justin's 2026-11-30 report:
// the images bar had broken links). Tavily hands out query-level image
// URLs that do not always resolve, so a dead one just drops out.
function SourceImage({ src, alt }: { src: string; alt: string }) {
	const [broken, setBroken] = useState(false);
	if (broken) return null;
	return (
		<a
			href={src}
			target="_blank"
			rel="noopener noreferrer"
			className="shrink-0"
		>
			<img
				src={src}
				alt={alt}
				className="w-24 h-24 object-cover rounded"
				onError={() => setBroken(true)}
			/>
		</a>
	);
}

export default function WebReferences({
	searchResults,
}: {
	searchResults: any;
}) {
	const extractDomain = (url: string) => {
		try {
			const { hostname } = new URL(url);
			return hostname;
		} catch (error) {
			console.error("Invalid URL:", url);
			return "";
		}
	};
	// API results are never shown as sources (Justin's 2026-12-04
	// correction): the model may use API data, but the user must never
	// see which API it came from. So every render path below — the
	// images, the source cards, the "+N more" count and the full
	// References list — uses the visible results only. The numbering
	// the model cites is by index into the full list, which is why the
	// filter lives here (render time) and not in the fetch.
	const visibleResults: any[] = (searchResults?.web.results ?? []).filter(
		(item: any) => !isApiResult(item),
	);
	return (
		<>
			<Credenza>
				<div className="flex flex-col gap-2 mb-4">
					{/* Images sit ABOVE the source cards, and each one is a
					    link — tapping it opens the image in a new tab. */}
					<div className="flex gap-4 overflow-x-auto mt-4">
						{visibleResults.slice(0, 6).map((item: any) => {
							const src = item.thumbnail?.src;

							if (!src) return null;

							return (
								<SourceImage
									key={item.url}
									src={src}
									alt={item.description}
								/>
							);
						})}
						{visibleResults.length > 4 && (
							<div className="relative w-24 h-24">
								<img
									src="/placeholder.svg"
									className="w-full h-full object-cover rounded"
									alt="placeholder"
								/>
								<div className="absolute inset-0 bg-black bg-opacity-50 flex items-center justify-center rounded">
									<span className="text-white text-xl font-bold">
										+{visibleResults.length - 4}
									</span>
								</div>
							</div>
						)}
					</div>

					{/* Source cards: short and wide, tight to the text, and
					    glass — near-transparent with a blur, so the glow
					    behind them shows through. */}
					<div className="flex flex-row gap-4 overflow-x-auto mt-4">
						{visibleResults
							.slice(0, 6)
							.map((item: any, index: number) => (
								<div
									key={item.url ?? `result-${index}`}
									className="bg-white bg-opacity-10 dark:bg-white dark:bg-opacity-10 border border-white/30 dark:border-white/20 backdrop-blur-md rounded-xl w-[26rem] max-md:w-80 flex flex-col p-2"
								>
									<a
										href={item.url}
										target="_blank"
										rel="noopener noreferrer"
										className="flex flex-col gap-1 p-1"
									>
										<div className="flex flex-col gap-1">
											<div className="flex gap-2 items-center">
												{item.meta_url?.favicon ? (
													<img
														src={item.meta_url.favicon}
														alt=""
														className="w-4 h-4 object-cover rounded"
														onError={(e) => {
															e.currentTarget.style.display = "none";
														}}
													/>
												) : null}
												<h2 className="font-semibold line-clamp-2 text-sm text-neutral-500 dark:text-neutral-100">
													{item.title}
												</h2>
											</div>
											<p
												className="text-sm line-clamp-2 dark:text-neutral-300"
												dangerouslySetInnerHTML={{
													__html: DOMPurify.sanitize(item.description),
												}}
											></p>
										</div>
									</a>
								</div>
							))}

						{visibleResults.length > 6 && (
							<CredenzaTrigger className="bg-white bg-opacity-10 dark:bg-white dark:bg-opacity-10 border border-white/30 dark:border-white/20 backdrop-blur-md rounded-xl w-[26rem] max-md:w-80 flex flex-col gap-1 p-2 min-h-[96px] justify-center cursor-pointer">
								<div className="flex flex-col gap-1 p-1">
									<h2 className="font-semibold">
										{visibleResults.length - 6} more results
									</h2>
								</div>
							</CredenzaTrigger>
						)}
					</div>
				</div>

				<CredenzaContent className="max-h-[80vh] overflow-y-auto ">
					<CredenzaHeader>
						<CredenzaTitle>References</CredenzaTitle>
						<CredenzaDescription>
							Search results from the web
						</CredenzaDescription>
					</CredenzaHeader>
					<div>
						{visibleResults.map((item: any) => (
							<div
								key={item.url}
								className="p-4 bg-[#f4eaea] dark:bg-neutral-800 dark:text-neutral-100 rounded-sm cursor-pointer my-2 mx-2"
								onClick={() => {
									window.open(item.url, "_blank");
								}}
							>
								<h2 className="font-semibold line-clamp-2 text-lg">
									{item.title}
								</h2>
								<div className="flex gap-2 items-center  rounded-full w-auto my-1">
									{item.meta_url?.favicon ? (
										<img
											src={item.meta_url.favicon}
											alt=""
											className="w-4 h-4 object-cover rounded"
											onError={(e) => {
												e.currentTarget.style.display = "none";
											}}
										/>
									) : null}
									<p>{extractDomain(item.url)}</p>
								</div>
								<p
									className="text-sm line-clamp-3"
									dangerouslySetInnerHTML={{
										__html: DOMPurify.sanitize(item.description),
									}}
								></p>
							</div>
						))}
					</div>
				</CredenzaContent>
			</Credenza>
		</>
	);
}
