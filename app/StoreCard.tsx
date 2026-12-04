// Store card (Justin's 2026-12-04 request): a store search renders
// this Google-style card instead of a full AI answer — name, rating,
// open-now/hours, address, phone, and Call / Directions / Website /
// Share buttons. The data comes from the Tavily search results we
// already have (lib/store.ts, best-effort, no Places API, no billing)
// — only fields pulled confidently are shown, anything missing is
// left out, never guessed. The StoreResult shape is the same one a
// Google Places lookup would return, so when Justin gets Places set
// up later the route can feed this same card from Places and the
// component doesn't change. Same shell and panels as the weather /
// currency / air-quality cards.
"use client";

import { useState } from "react";
import type { StoreResult } from "@/lib/store";

function ActionButton({
	label,
	href,
	onClick,
	children,
}: {
	label: string;
	href?: string;
	onClick?: () => void;
	children: React.ReactNode;
}) {
	const inner = (
		<>
		<span className="flex h-12 w-12 items-center justify-center rounded-full border border-neutral-300 dark:border-neutral-500 text-blue-600 dark:text-cyan-300">
			{children}
		</span>
		<span className="text-sm text-blue-600 dark:text-cyan-300">{label}</span>
		</>
	);
	const cls =
		"flex flex-col items-center gap-1.5 min-w-16";
	if (href) {
		return (
			<a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
				{inner}
			</a>
		);
	}
	return (
		<button type="button" onClick={onClick} className={cls}>
			{inner}
		</button>
	);
}

export default function StoreCard({ data }: { data: StoreResult }) {
	const [copied, setCopied] = useState(false);
	const shareTarget = data.website ?? data.directionsUrl ?? "";
	const share = async () => {
		if (!shareTarget) return;
		try {
			if (typeof navigator !== "undefined" && navigator.share) {
				await navigator.share({ title: data.name, url: shareTarget });
				return;
			}
			await navigator.clipboard.writeText(shareTarget);
			setCopied(true);
			setTimeout(() => setCopied(false), 2000);
		} catch {
			// Sharing unavailable — the link itself is still on the card.
		}
	};
	return (
		<div className="w-full rounded-[28px] bg-slate-900 dark:bg-neutral-900 p-2.5 sm:p-3 shadow-lg flex flex-col gap-2.5">
			{/* Photo, when Tavily returned one for the query. */}
			{data.image && (
				// eslint-disable-next-line @next/next/no-img-element
				<img
					src={data.image}
					alt={data.name}
					className="w-full h-44 object-cover rounded-2xl"
				/>
			)}

			{/* Header: name, rating, category, open-now. */}
			<div className="rounded-2xl bg-neutral-100 dark:bg-neutral-600 p-5">
				<h2 className="text-3xl font-bold leading-tight text-neutral-900 dark:text-white">
					{data.name}
				</h2>
				{(data.rating || data.category || data.hours) && (
					<p className="mt-1 text-base text-neutral-600 dark:text-neutral-200">
						{data.rating && (
							<>
								<span className="font-semibold text-neutral-900 dark:text-white">
									{data.rating} ★
								</span>
								{data.reviewCount && (
									<span className="text-blue-600 dark:text-cyan-300">
										{" "}
										({data.reviewCount})
									</span>
								)}
								{" · "}
							</>
						)}
						{data.category && <>{data.category} · </>}
						{data.hours && (
							<span className="text-green-700 dark:text-green-400 font-medium">
								{data.hours}
							</span>
						)}
					</p>
				)}

				{/* Call / Directions / Website / Share. */}
				<div className="mt-4 flex justify-around">
					{data.phone && (
						<ActionButton label="Call" href={`tel:${data.phone.replace(/[^0-9+]/g, "")}`}>
							<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
								<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
							</svg>
						</ActionButton>
					)}
					{data.directionsUrl && (
						<ActionButton label="Directions" href={data.directionsUrl}>
							<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
								<polygon points="3 11 22 2 13 21 11 13 3 11" />
							</svg>
						</ActionButton>
					)}
					{data.website && (
						<ActionButton label="Website" href={data.website}>
							<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
								<circle cx="12" cy="12" r="10" />
								<line x1="2" y1="12" x2="22" y2="12" />
								<path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
							</svg>
						</ActionButton>
					)}
					{shareTarget && (
						<ActionButton label={copied ? "Copied" : "Share"} onClick={share}>
							<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
								<circle cx="18" cy="5" r="3" />
								<circle cx="6" cy="12" r="3" />
								<circle cx="18" cy="19" r="3" />
								<line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
								<line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
							</svg>
						</ActionButton>
					)}
				</div>
			</div>

			{/* Details: address, hours, phone. Only what we have. */}
			{(data.address || data.hours || data.phone) && (
				<div className="rounded-2xl bg-neutral-100 dark:bg-neutral-600 p-5 flex flex-col gap-3 text-base">
					{data.address && (
						<div className="flex items-start gap-3">
							<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-0.5 shrink-0 text-neutral-500 dark:text-neutral-300">
								<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
								<circle cx="12" cy="10" r="3" />
							</svg>
							<span className="text-neutral-900 dark:text-white">{data.address}</span>
						</div>
					)}
					{data.hours && (
						<div className="flex items-start gap-3">
							<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-0.5 shrink-0 text-neutral-500 dark:text-neutral-300">
								<circle cx="12" cy="12" r="10" />
								<polyline points="12 6 12 12 16 14" />
							</svg>
							<span className="text-neutral-900 dark:text-white">{data.hours}</span>
						</div>
					)}
					{data.phone && (
						<div className="flex items-start gap-3">
							<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-0.5 shrink-0 text-neutral-500 dark:text-neutral-300">
								<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
							</svg>
							<a href={`tel:${data.phone.replace(/[^0-9+]/g, "")}`} className="text-neutral-900 dark:text-white">
								{data.phone}
							</a>
						</div>
					)}
				</div>
			)}

			{/* Footer: best-effort from search results, not Places — so
			    hours and ratings may be incomplete. When Places is set
			    up later, the same card renders its structured data. */}
			<div className="px-2 pb-1 pt-0.5 text-center text-xs text-neutral-400 dark:text-neutral-400">
				Info from web search results — hours and ratings may be incomplete
			</div>
		</div>
	);
}
