'use client';

import { useCallback, useEffect, useState } from "react";

// Admin center for OpenSearch. Reachable ONLY by typing /admin directly —
// nothing in the app links here. Password gate + 12h session cookie;
// settings are stored in Vercel KV when connected, otherwise the page
// shows the live defaults and says saving won't stick.

type Settings = {
	systemPrompt: string;
	modelCandidates: string[];
	probeTimeoutMs: number;
	streamTimeoutMs: number;
	memoryEnabled: boolean;
	memoryThreshold: number;
	memoryLimit: number;
	tavilyMaxResults: number;
	tavilySearchDepth: "basic" | "advanced";
	tavilyIncludeImages: boolean;
	thinkingSteps: string[];
};

type Stats = { searches: number; answers: number; models: Record<string, number> };
type AdminError = { time: string; route: string; message: string };
type Snapshot = {
	authenticated: boolean;
	kvConfigured: boolean;
	hasPassword: boolean;
	settings?: Settings;
	defaults?: Settings;
	stats?: Stats;
	errors?: AdminError[];
};

const inputCls =
	"w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 p-2 text-sm";
const btnCls =
	"rounded-lg bg-black text-white dark:bg-white dark:text-black px-4 py-2 text-sm disabled:opacity-50";
const cardCls =
	"rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white/60 dark:bg-neutral-900/60 p-4 flex flex-col gap-3";
const labelCls = "text-sm font-semibold";

function Section({
	title,
	children,
	onSave,
	saving,
}: {
	title: string;
	children: React.ReactNode;
	onSave?: () => void;
	saving?: boolean;
}) {
	return (
		<section className={cardCls}>
			<div className="flex items-center justify-between gap-2">
				<h2 className="text-lg font-bold">{title}</h2>
				{onSave && (
					<button className={btnCls} onClick={onSave} disabled={saving}>
						{saving ? "Saving…" : "Save"}
					</button>
				)}
			</div>
			{children}
		</section>
	);
}

export default function AdminPage() {
	const [snap, setSnap] = useState<Snapshot | null>(null);
	const [settings, setSettings] = useState<Settings | null>(null);
	const [password, setPassword] = useState("");
	const [loginError, setLoginError] = useState("");
	const [notice, setNotice] = useState("");
	const [saving, setSaving] = useState<string | null>(null);
	const [pwCurrent, setPwCurrent] = useState("");
	const [pwNext, setPwNext] = useState("");
	const [pwConfirm, setPwConfirm] = useState("");

	const load = useCallback(async () => {
		try {
			const res = await fetch("/api/admin/status");
			const data = (await res.json()) as Snapshot;
			setSnap(data);
			if (data.settings) setSettings(data.settings);
		} catch {
			setSnap(null);
		}
	}, []);

	useEffect(() => {
		load();
	}, [load]);

	const save = async (section: string, next: Settings) => {
		setSaving(section);
		setNotice("");
		try {
			const res = await fetch("/api/admin/settings", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ settings: next }),
			});
			const data = (await res.json()) as { ok?: boolean; error?: string };
			if (!res.ok) throw new Error(data.error ?? "Save failed.");
			setNotice(`${section} saved.`);
			setSettings(next);
		} catch (e) {
			setNotice(e instanceof Error ? e.message : "Save failed.");
		} finally {
			setSaving(null);
		}
	};

	const login = async (e: React.FormEvent) => {
		e.preventDefault();
		setLoginError("");
		const res = await fetch("/api/admin/login", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ password }),
		});
		if (!res.ok) {
			const data = (await res.json().catch(() => ({}))) as { error?: string };
			setLoginError(data.error ?? "Sign-in failed.");
			return;
		}
		setPassword("");
		load();
	};

	const logout = async () => {
		await fetch("/api/admin/logout", { method: "POST" });
		setSnap((s) => (s ? { ...s, authenticated: false } : s));
		setSettings(null);
	};

	const changePassword = async (e: React.FormEvent) => {
		e.preventDefault();
		setNotice("");
		if (pwNext !== pwConfirm) {
			setNotice("New passwords don't match.");
			return;
		}
		const res = await fetch("/api/admin/password", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ current: pwCurrent, next: pwNext }),
		});
		const data = (await res.json().catch(() => ({}))) as {
			ok?: boolean;
			error?: string;
		};
		if (!res.ok) {
			setNotice(data.error ?? "Password change failed.");
			return;
		}
		setNotice("Password changed. Your current session still works.");
		setPwCurrent("");
		setPwNext("");
		setPwConfirm("");
	};

	const clearErrors = async () => {
		await fetch("/api/admin/errors", { method: "DELETE" });
		load();
	};

	if (!snap) {
		return (
			<main className="min-h-screen flex items-center justify-center p-6">
				<p className="text-muted-foreground">Loading…</p>
			</main>
		);
	}

	if (!snap.authenticated) {
		return (
			<main className="min-h-screen flex flex-col items-center justify-center p-6 gap-4">
				<h1 className="text-2xl font-bold">OpenSearch Admin</h1>
				{!snap.hasPassword ? (
					<p className="text-sm text-red-600 max-w-md text-center">
						No admin password is set. Set the ADMIN_PASSWORD_HASH
						environment variable on the Vercel project and redeploy.
					</p>
				) : (
					<form onSubmit={login} className="flex flex-col gap-3 w-full max-w-xs">
						<input
							type="password"
							value={password}
							onChange={(e) => setPassword(e.target.value)}
							placeholder="Admin password"
							className={inputCls}
							autoFocus
						/>
						{loginError && (
							<p className="text-sm text-red-600">{loginError}</p>
						)}
						<button type="submit" className={btnCls}>
							Sign in
						</button>
					</form>
				)}
			</main>
		);
	}

	if (!settings || !snap.defaults) {
		return (
			<main className="min-h-screen flex items-center justify-center p-6">
				<p className="text-muted-foreground">Loading settings…</p>
			</main>
		);
	}

	const s = settings;
	const set = (patch: Partial<Settings>) => setSettings({ ...s, ...patch });

	return (
		<main className="min-h-screen flex flex-col items-center p-4 md:p-8 gap-4">
			<div className="w-full max-w-3xl flex items-center justify-between">
				<h1 className="text-2xl font-bold">OpenSearch Admin</h1>
				<button
					className="rounded-lg border border-neutral-300 dark:border-neutral-700 px-3 py-1.5 text-sm"
					onClick={logout}
				>
					Log out
				</button>
			</div>

			{!snap.kvConfigured && (
				<div className="w-full max-w-3xl rounded-xl border border-yellow-400 bg-yellow-50 dark:bg-yellow-950 p-4 text-sm">
					KV (Upstash Redis) is not connected to this project, so changes
					made here won&apos;t be saved — the app is running on its built-in
					defaults. Connect it in the Vercel dashboard (opensearch-ai →
					Storage → Upstash Redis) and redeploy to make saving work.
				</div>
			)}

			{notice && (
				<div className="w-full max-w-3xl rounded-xl border border-neutral-300 dark:border-neutral-700 p-3 text-sm">
					{notice}
				</div>
			)}

			<div className="w-full max-w-3xl flex flex-col gap-4">
				<Section title="Status">
					<p className="text-sm">
						KV connected: <strong>{snap.kvConfigured ? "Yes" : "No"}</strong>
					</p>
					<p className="text-sm">
						Searches: <strong>{snap.stats?.searches ?? 0}</strong> · Answers:{" "}
						<strong>{snap.stats?.answers ?? 0}</strong>
					</p>
					{snap.stats && Object.keys(snap.stats.models).length > 0 && (
						<p className="text-sm">
							Answers by model:{" "}
							{Object.entries(snap.stats.models)
								.map(([m, c]) => `${m}: ${c}`)
								.join(" · ")}
						</p>
					)}
				</Section>

				<Section
					title="AI instructions"
					onSave={() => save("AI instructions", s)}
					saving={saving === "AI instructions"}
				>
					<p className="text-sm text-muted-foreground">
						The system prompt every answer is built from.{" "}
						<code>{"{{MEMORIES}}"}</code> is replaced with relevant saved
						memories (or nothing when none matched), and{" "}
						<code>{"{{RESULTS}}"}</code> with the current search results.
						Keep both placeholders in place unless you want the model to
						answer without them.
					</p>
					<textarea
						value={s.systemPrompt}
						onChange={(e) => set({ systemPrompt: e.target.value })}
						rows={12}
						className={`${inputCls} font-mono`}
					/>
					<button
						className="self-start text-sm underline"
						onClick={() => set({ systemPrompt: snap.defaults!.systemPrompt })}
					>
						Reset instructions to default
					</button>
				</Section>

				<Section
					title="Models"
					onSave={() => save("Models", s)}
					saving={saving === "Models"}
				>
					<p className="text-sm text-muted-foreground">
						Gemini models, tried in order. A 1-token probe finds the first
						one answering right now. If Google retires one, its error
						message names the replacement.
					</p>
					<label className={labelCls}>Models (one per line, in order)</label>
					<textarea
						value={s.modelCandidates.join("\n")}
						onChange={(e) =>
							set({
								modelCandidates: e.target.value
									.split("\n")
									.map((x) => x.trim())
									.filter(Boolean),
							})
						}
						rows={3}
						className={`${inputCls} font-mono`}
					/>
					<div className="flex gap-4">
						<label className="flex flex-col gap-1 text-sm flex-1">
							Probe timeout (seconds)
							<input
								type="number"
								min={1}
								max={60}
								value={Math.round(s.probeTimeoutMs / 1000)}
								onChange={(e) =>
									set({
										probeTimeoutMs:
											Math.max(1, Number(e.target.value) || 15) * 1000,
									})
								}
								className={inputCls}
							/>
						</label>
						<label className="flex flex-col gap-1 text-sm flex-1">
							Answer timeout (seconds)
							<input
								type="number"
								min={10}
								max={300}
								value={Math.round(s.streamTimeoutMs / 1000)}
								onChange={(e) =>
									set({
										streamTimeoutMs:
											Math.max(10, Number(e.target.value) || 120) * 1000,
									})
								}
								className={inputCls}
							/>
						</label>
					</div>
				</Section>

				<Section
					title="Memory"
					onSave={() => save("Memory", s)}
					saving={saving === "Memory"}
				>
					<label className="flex items-center gap-2 text-sm">
						<input
							type="checkbox"
							checked={s.memoryEnabled}
							onChange={(e) => set({ memoryEnabled: e.target.checked })}
						/>
						Use saved memories when answering
					</label>
					<div className="flex gap-4">
						<label className="flex flex-col gap-1 text-sm flex-1">
							Relevance threshold (0–1, higher = stricter)
							<input
								type="number"
								min={0}
								max={1}
								step={0.05}
								value={s.memoryThreshold}
								onChange={(e) =>
									set({ memoryThreshold: Number(e.target.value) || 0 })
								}
								className={inputCls}
							/>
						</label>
						<label className="flex flex-col gap-1 text-sm flex-1">
							Max memories per answer
							<input
								type="number"
								min={0}
								max={10}
								value={s.memoryLimit}
								onChange={(e) =>
									set({ memoryLimit: Number(e.target.value) || 0 })
								}
								className={inputCls}
							/>
						</label>
					</div>
					<p className="text-sm text-muted-foreground">
						Only memories scoring above the threshold for the current
						question are used. Below it, the answer uses the web results
						only and never mentions past searches.
					</p>
				</Section>

				<Section
					title="Search"
					onSave={() => save("Search", s)}
					saving={saving === "Search"}
				>
					<div className="flex gap-4">
						<label className="flex flex-col gap-1 text-sm flex-1">
							Results per search
							<input
								type="number"
								min={1}
								max={20}
								value={s.tavilyMaxResults}
								onChange={(e) =>
									set({ tavilyMaxResults: Number(e.target.value) || 10 })
								}
								className={inputCls}
							/>
						</label>
						<label className="flex flex-col gap-1 text-sm flex-1">
							Search depth
							<select
								value={s.tavilySearchDepth}
								onChange={(e) =>
									set({
										tavilySearchDepth:
											e.target.value === "advanced" ? "advanced" : "basic",
									})
								}
								className={inputCls}
							>
								<option value="basic">Basic (faster)</option>
								<option value="advanced">Advanced (deeper)</option>
							</select>
						</label>
					</div>
					<label className="flex items-center gap-2 text-sm">
						<input
							type="checkbox"
							checked={s.tavilyIncludeImages}
							onChange={(e) => set({ tavilyIncludeImages: e.target.checked })}
						/>
						Include images for source cards
					</label>
				</Section>

				<Section
					title="Thinking steps"
					onSave={() => save("Thinking steps", s)}
					saving={saving === "Thinking steps"}
				>
					<p className="text-sm text-muted-foreground">
						The three stages shown while a search runs, in order:
						searching the web, checking memories, writing the answer.
						Each shows once, as that stage runs (one per line).
					</p>
					<textarea
						value={s.thinkingSteps.join("\n")}
						onChange={(e) =>
							set({
								thinkingSteps: e.target.value
									.split("\n")
									.map((x) => x.trim())
									.filter(Boolean),
							})
						}
						rows={4}
						className={inputCls}
					/>
				</Section>

				<Section title="Recent errors">
					{snap.errors && snap.errors.length > 0 ? (
						<ul className="flex flex-col gap-2 text-sm">
							{snap.errors.map((err, i) => (
								<li
									key={`${err.time}-${i}`}
									className="rounded-lg border border-neutral-300 dark:border-neutral-700 p-2"
								>
									<p className="text-xs text-muted-foreground">
										{new Date(err.time).toLocaleString()} · {err.route}
									</p>
									<p>{err.message}</p>
								</li>
							))}
						</ul>
					) : (
						<p className="text-sm text-muted-foreground">
							No errors logged.
						</p>
					)}
					<button className="self-start text-sm underline" onClick={clearErrors}>
						Clear error log
					</button>
				</Section>

				<Section title="Danger zone">
					<div className="flex flex-col gap-3">
						<button
							className="self-start rounded-lg border border-red-400 text-red-600 px-4 py-2 text-sm"
							onClick={() => {
								if (snap.defaults) {
									setSettings(snap.defaults);
									save("All settings", snap.defaults);
								}
							}}
						>
							Reset all settings to defaults
						</button>
						<form onSubmit={changePassword} className="flex flex-col gap-2">
							<p className={labelCls}>Change admin password</p>
							<input
								type="password"
								value={pwCurrent}
								onChange={(e) => setPwCurrent(e.target.value)}
								placeholder="Current password"
								className={inputCls}
							/>
							<input
								type="password"
								value={pwNext}
								onChange={(e) => setPwNext(e.target.value)}
								placeholder="New password (8+ characters)"
								className={inputCls}
							/>
							<input
								type="password"
								value={pwConfirm}
								onChange={(e) => setPwConfirm(e.target.value)}
								placeholder="Repeat new password"
								className={inputCls}
							/>
							<button type="submit" className={`${btnCls} self-start`}>
								Change password
							</button>
						</form>
					</div>
				</Section>
			</div>
		</main>
	);
}
