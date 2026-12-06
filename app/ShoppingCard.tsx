// Shopping product card (Justin's 2026-12-06 request, intent router
// part 4): a shopping question renders this product grid, not the
// normal answer + sources. Same shell as the weather and currency
// cards (dark navy/black outer, lighter grey inner panels), so the
// cards feel like one family. Each product is a tile — photo, title,
// price, merchant, rating — and tapping it opens the merchant's
// page. Prices are snapshots from Google Shopping, not live stock
// levels, and the footer says so.
import type { ShoppingResult } from "@/lib/shopping";

function formatReviews(n: number): string {
	if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
	return String(n);
}

export default function ShoppingCard({ data }: { data: ShoppingResult }) {
	return (
		<div className="w-full rounded-[28px] bg-slate-900 dark:bg-neutral-900 p-2.5 sm:p-3 shadow-lg flex flex-col gap-2.5">
			{/* Header: what was searched, and how many products. */}
			<div className="px-2 pt-1">
				<div className="text-base font-bold text-white">
					{data.query}
				</div>
				<div className="text-xs text-neutral-400">
					{data.products.length} product
					{data.products.length === 1 ? "" : "s"} · tap one to open
					the store
				</div>
			</div>

			{/* Product grid: 2 columns, photo first. */}
			<div className="grid grid-cols-2 gap-2.5">
				{data.products.map((p) => (
					<a
						key={`${p.source}-${p.title}-${p.link}`}
						href={p.link}
						target="_blank"
						rel="noopener noreferrer"
						className="rounded-2xl bg-neutral-100 dark:bg-neutral-600 p-3 flex flex-col gap-2 no-underline"
					>
						{/* Photo. */}
						<div className="w-full aspect-square rounded-xl bg-white flex items-center justify-center overflow-hidden">
							{p.thumbnail ? (
								// eslint-disable-next-line @next/next/no-img-element
								<img
									src={p.thumbnail}
									alt={p.title}
									loading="lazy"
									className="max-h-full max-w-full object-contain"
								/>
							) : (
								<span className="text-3xl font-black text-neutral-300">
									{p.title.slice(0, 1)}
								</span>
							)}
						</div>
						{/* Title, clamped to two lines. */}
						<div className="text-sm font-bold leading-snug text-neutral-900 dark:text-white line-clamp-2">
							{p.title}
						</div>
						{/* Price, big. */}
						{p.price ? (
							<div className="text-lg font-black text-neutral-900 dark:text-white">
								{p.price}
							</div>
						) : null}
						{/* Merchant + rating. */}
						<div className="text-xs font-medium text-neutral-600 dark:text-neutral-200">
							{p.source}
							{p.rating !== undefined ? (
								<span>
									{" · ★ "}
									{p.rating}
									{p.reviews !== undefined
										? ` (${formatReviews(p.reviews)})`
										: ""}
								</span>
							) : null}
						</div>
						{p.delivery ? (
							<div className="text-xs text-neutral-500 dark:text-neutral-300">
								{p.delivery}
							</div>
						) : null}
					</a>
				))}
			</div>

			{/* Footer: prices are snapshots, and the credit. */}
			<div className="px-2 pb-1 pt-0.5 text-center text-xs text-neutral-400 dark:text-neutral-400">
				Prices are snapshots
				{data.engine === "walmart" ? " from Walmart" : " from Google Shopping"} — check
				the store for live stock and the final price
				<br />
				Product results: SerpApi (
				{data.engine === "walmart" ? "Walmart" : "Google Shopping"})
			</div>
		</div>
	);
}
