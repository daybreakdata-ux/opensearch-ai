// Currency conversion card (Justin's 2026-12-04 request, intent
// router part 2): a conversion question renders this structured
// card, not the normal answer + sources. Same shell and panels as
// the weather card (round 3: dark navy/black outer, lighter grey
// inner panels), so the two cards feel like one family. The big
// conversion is the hero; a quick-amounts strip below it covers the
// round numbers people actually check; the footer names the fixing
// date and says plainly that Frankfurter's rates are daily
// reference fixings, not live market quotes.
import type { CurrencyResult } from "@/lib/currency";
import { currencySymbol } from "@/lib/currency-intent";

// Currencies whose amounts are large enough that decimals are
// noise (yen, won, dong, rupiah) — show whole numbers for them.
const ZERO_DECIMAL = new Set(["JPY", "KRW", "VND", "IDR"]);

function formatMoney(value: number, code: string): string {
	const decimals = ZERO_DECIMAL.has(code.toUpperCase()) ? 0 : 2;
	return value.toLocaleString("en-US", {
		minimumFractionDigits: decimals,
		maximumFractionDigits: decimals,
	});
}

// A rate to up to 6 decimals, trailing zeros trimmed ("0.92344",
// "160.78", "1.0829") — rates need more precision than amounts.
function formatRate(rate: number): string {
	if (!Number.isFinite(rate) || rate <= 0) return "";
	return rate
		.toFixed(6)
		.replace(/0+$/, "")
		.replace(/\.$/, "");
}

// "2026-12-04" -> "Dec 4, 2026" (the fixing date Frankfurter
// returns is a plain date, so parse it at noon to dodge timezone
// shifts).
function dateLabel(isoDate: string): string {
	const d = new Date(`${isoDate}T12:00:00`);
	if (Number.isNaN(d.getTime())) return isoDate;
	return d.toLocaleDateString("en-US", {
		month: "short",
		day: "numeric",
		year: "numeric",
	});
}

// The amount with its symbol when the currency has one ("$100"),
// otherwise the code ("100 USD"). The hero uses this; the
// quick-amounts strip uses the code form so the two sides stay
// scannable.
function displayAmount(value: number, code: string): string {
	const symbol = currencySymbol(code);
	const formatted = formatMoney(value, code);
	return symbol ? `${symbol}${formatted}` : `${formatted} ${code}`;
}

const QUICK_AMOUNTS = [1, 5, 10, 50, 100, 500, 1000];

export default function CurrencyCard({ data }: { data: CurrencyResult }) {
	const fromSymbol = currencySymbol(data.from);
	const toSymbol = currencySymbol(data.to);
	return (
		<div className="w-full rounded-[28px] bg-slate-900 dark:bg-neutral-900 p-2.5 sm:p-3 shadow-lg flex flex-col gap-2.5">
			{/* Hero: the conversion itself, big. */}
			<div className="rounded-2xl bg-neutral-100 dark:bg-neutral-600 p-5">
				<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
					<span className="flex items-center gap-2">
						<span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 text-lg font-bold">
							{fromSymbol ?? data.from.slice(0, 1)}
						</span>
						<span className="text-3xl sm:text-4xl font-black tracking-tight text-neutral-900 dark:text-white">
							{displayAmount(data.amount, data.from)}
						</span>
					</span>
					<span className="text-2xl sm:text-3xl font-black text-neutral-400 dark:text-neutral-300">
						=
					</span>
					<span className="flex items-center gap-2">
						<span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 text-lg font-bold">
							{toSymbol ?? data.to.slice(0, 1)}
						</span>
						<span className="text-3xl sm:text-4xl font-black tracking-tight text-neutral-900 dark:text-white">
							{displayAmount(data.converted, data.to)}
						</span>
					</span>
				</div>
				<div className="mt-3 text-sm font-medium text-neutral-600 dark:text-neutral-200">
					{formatMoney(data.amount, data.from)} {data.fromName} (
					{data.from}) = {formatMoney(data.converted, data.to)}{" "}
					{data.toName} ({data.to})
				</div>
				<div className="mt-1 text-sm text-neutral-600 dark:text-neutral-200">
					1 {data.from} = {formatRate(data.rate)} {data.to} · 1{" "}
					{data.to} = {formatRate(data.inverseRate)} {data.from}
				</div>
			</div>

			{/* Quick amounts: the round numbers, converted. */}
			<div className="rounded-2xl bg-neutral-100 dark:bg-neutral-600 p-5">
				<div className="text-xs font-bold uppercase tracking-wide text-neutral-500 dark:text-neutral-300 mb-3">
					Quick amounts
				</div>
				<div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
					{QUICK_AMOUNTS.map((n) => (
						<div
							key={n}
							className="rounded-xl bg-white/70 dark:bg-white/10 px-3 py-2"
						>
							<div className="text-sm font-bold text-neutral-900 dark:text-white">
								{formatMoney(n, data.from)} {data.from}
							</div>
							<div className="text-sm text-neutral-600 dark:text-neutral-200">
								= {formatMoney(n * data.rate, data.to)} {data.to}
							</div>
						</div>
					))}
					{/* The requested amount, when it isn't one of the
					    round numbers above — so the strip always
					    contains the conversion the user asked for. */}
					{!QUICK_AMOUNTS.includes(data.amount) && (
						<div className="rounded-xl bg-cyan-500/20 dark:bg-cyan-500/25 px-3 py-2">
							<div className="text-sm font-bold text-neutral-900 dark:text-white">
								{formatMoney(data.amount, data.from)} {data.from}
							</div>
							<div className="text-sm text-neutral-600 dark:text-neutral-200">
								= {formatMoney(data.converted, data.to)} {data.to}
							</div>
						</div>
					)}
				</div>
			</div>

			{/* Footer: which day's fixing this is, and the credit. */}
			<div className="px-2 pb-1 pt-0.5 text-center text-xs text-neutral-400 dark:text-neutral-400">
				Rate as of {dateLabel(data.date)} · Daily reference rate,
				not a live market quote
				<br />
				Exchange rates: Frankfurter (frankfurter.dev)
			</div>
		</div>
	);
}
