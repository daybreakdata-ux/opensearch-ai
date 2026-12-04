// Air-quality card (Justin's 2026-12-04 request, intent router
// part 3, "Both" layout): an air-quality question renders this
// standalone card; the weather card also carries a compact AQI strip
// (see WeatherCard). Same shell and panels as the weather card
// (round 3: dark navy/black outer, lighter grey inner panels). The
// big AQI number + category is the hero; pollutant rows and a
// next-hours strip follow; the footer says plainly that the values
// are a modelled forecast (CAMS global model, not a ground station),
// and credits Open-Meteo.
import type { AirQualityResult } from "@/lib/air-quality";
import { aqiCategory } from "@/lib/air-quality";

function hourLabel(isoHour: string): string {
	const h = parseInt(isoHour.slice(11, 13), 10);
	if (!Number.isFinite(h)) return "";
	if (h === 0) return "12 AM";
	if (h === 12) return "12 PM";
	return h < 12 ? `${h} AM` : `${h - 12} PM`;
}

// US EPA AQI bands, in order, for the scale bar under the hero.
const AQI_BANDS = [
	{ max: 50, color: "#22c55e" },
	{ max: 100, color: "#eab308" },
	{ max: 150, color: "#f97316" },
	{ max: 200, color: "#ef4444" },
	{ max: 300, color: "#a855f7" },
	{ max: 500, color: "#7f1d1d" },
];

function PollutantRow({
	label,
	value,
	unit,
}: {
	label: string;
	value: number | null;
	unit: string;
}) {
	return (
		<div className="flex items-center justify-between py-2 border-t border-neutral-300 dark:border-neutral-500 first:border-t-0">
			<span className="text-neutral-600 dark:text-neutral-200">{label}</span>
			<span className="font-semibold text-base text-neutral-900 dark:text-white">
				{value === null ? "—" : `${value} ${unit}`}
			</span>
		</div>
	);
}

export default function AirQualityCard({ data }: { data: AirQualityResult }) {
	const cur = data.current;
	const cat = aqiCategory(cur.usAqi);
	// Marker position on the 0–500 scale bar (clamped so it stays on the bar).
	const markerPct = Math.min(100, Math.max(0, (cur.usAqi / 500) * 100));
	return (
		<div className="w-full rounded-[28px] bg-slate-900 dark:bg-neutral-900 p-2.5 sm:p-3 shadow-lg flex flex-col gap-2.5">
			{/* Hero: the AQI itself, big, in its category colour. */}
			<div className="rounded-2xl bg-neutral-100 dark:bg-neutral-600 p-5">
				<p className="text-sm font-medium text-neutral-600 dark:text-neutral-200">
					{data.location.label}
				</p>
				<div className="mt-1 flex items-end gap-3">
					<span
						className="text-6xl font-black leading-none"
						style={{ color: cat.color }}
					>
						{cur.usAqi}
					</span>
					<span className="pb-1">
						<span className="block text-lg font-semibold leading-tight text-neutral-900 dark:text-white">
							{cat.label}
						</span>
						<span className="block text-sm text-neutral-600 dark:text-neutral-200">
							US Air Quality Index
						</span>
					</span>
				</div>
				{/* Scale bar: the six EPA bands, with a marker at today's value. */}
				<div className="relative mt-4 h-2.5 rounded-full overflow-hidden flex">
					{AQI_BANDS.map((b) => (
						<span
							key={b.max}
							className="h-full"
							style={{
								background: b.color,
								// Bands are 50/50/50/50/100/200 wide on a 0–500 scale.
								width: `${((b.max - (AQI_BANDS[AQI_BANDS.indexOf(b) - 1]?.max ?? 0)) / 500) * 100}%`,
							}}
						/>
					))}
					<span
						className="absolute top-0 h-full w-0.5 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]"
						style={{ left: `${markerPct}%` }}
					/>
				</div>
				<div className="mt-1.5 flex justify-between text-[11px] font-medium text-neutral-500 dark:text-neutral-300">
					<span>0</span>
					<span>50</span>
					<span>100</span>
					<span>150</span>
					<span>200</span>
					<span>300</span>
					<span>500</span>
				</div>
			</div>

			{/* Pollutants, µg/m³. */}
			<div className="rounded-2xl bg-neutral-100 dark:bg-neutral-600 p-5">
				<p className="text-sm font-semibold mb-1">Pollutants</p>
				<PollutantRow label="PM2.5" value={cur.pm25} unit="µg/m³" />
				<PollutantRow label="PM10" value={cur.pm10} unit="µg/m³" />
				<PollutantRow label="Ozone" value={cur.ozone} unit="µg/m³" />
				<PollutantRow label="Nitrogen dioxide" value={cur.nitrogenDioxide} unit="µg/m³" />
				<PollutantRow label="Sulphur dioxide" value={cur.sulphurDioxide} unit="µg/m³" />
				<PollutantRow label="Carbon monoxide" value={cur.carbonMonoxide} unit="µg/m³" />
			</div>

			{/* Next 12 hours: one small bar per hour, coloured by its band. */}
			{data.hourly.length > 0 && (
				<div className="rounded-2xl bg-neutral-100 dark:bg-neutral-600 p-5">
					<p className="text-sm font-semibold mb-3">Next 12 hours</p>
					<div className="flex gap-2 overflow-x-auto pb-1">
						{data.hourly.map((h) => {
							const c = aqiCategory(h.usAqi);
							return (
								<div
									key={h.time}
									className="flex shrink-0 w-14 flex-col items-center gap-1 rounded-xl bg-neutral-200 dark:bg-neutral-500/60 px-1 py-2.5 text-center"
								>
									<span className="text-xs text-neutral-500 dark:text-neutral-300">
										{hourLabel(h.time)}
									</span>
									<span
										className="flex h-10 w-2.5 items-end overflow-hidden rounded-full bg-neutral-300 dark:bg-neutral-500"
										aria-hidden
									>
										<span
											className="w-full rounded-full"
											style={{
												background: c.color,
												height: `${Math.min(100, Math.max(8, (h.usAqi / 200) * 100))}%`,
											}}
										/>
									</span>
									<span
										className="text-sm font-semibold"
										style={{ color: c.color }}
									>
										{h.usAqi}
									</span>
								</div>
							);
						})}
					</div>
				</div>
			)}

			{/* Footer: modelled forecast, and the credit. */}
			<div className="px-2 pb-1 pt-0.5 text-center text-xs text-neutral-400 dark:text-neutral-400">
				Modelled forecast, not a ground-station reading
				<br />
				Air quality: Open-Meteo
			</div>
		</div>
	);
}
