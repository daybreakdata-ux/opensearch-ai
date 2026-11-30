import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
	ADMIN_COOKIE,
	DEFAULT_SETTINGS,
	getSettings,
	kvConfigured,
	saveSettings,
	verifySessionValue,
} from "@/lib/admin";

async function authed() {
	return verifySessionValue(cookies().get(ADMIN_COOKIE)?.value);
}

export const GET = async () => {
	if (!(await authed())) {
		return NextResponse.json({ error: "Not signed in." }, { status: 401 });
	}
	const settings = await getSettings();
	return NextResponse.json({
		settings,
		defaults: DEFAULT_SETTINGS,
		kvConfigured: kvConfigured(),
	});
};

export const POST = async (request: Request) => {
	if (!(await authed())) {
		return NextResponse.json({ error: "Not signed in." }, { status: 401 });
	}
	const body = (await request.json().catch(() => ({}))) as {
		settings?: unknown;
	};
	if (!body.settings || typeof body.settings !== "object") {
		return NextResponse.json({ error: "No settings sent." }, { status: 400 });
	}
	const persisted = await saveSettings(
		body.settings as Parameters<typeof saveSettings>[0],
	);
	if (!persisted) {
		return NextResponse.json(
			{
				error:
					"KV is not connected, so settings can't be saved yet. Connect Upstash Redis to the opensearch-ai project in the Vercel dashboard (Storage), then redeploy.",
			},
			{ status: 503 },
		);
	}
	return NextResponse.json({ ok: true });
};
