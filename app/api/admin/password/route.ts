import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
	ADMIN_COOKIE,
	getPasswordHash,
	hashPassword,
	kvConfigured,
	setPasswordHash,
	verifyPassword,
	verifySessionValue,
} from "@/lib/admin";

export const POST = async (request: Request) => {
	if (
		!(await verifySessionValue(cookies().get(ADMIN_COOKIE)?.value))
	) {
		return NextResponse.json({ error: "Not signed in." }, { status: 401 });
	}
	const body = (await request.json().catch(() => ({}))) as {
		current?: unknown;
		next?: unknown;
	};
	if (typeof body.current !== "string" || typeof body.next !== "string") {
		return NextResponse.json(
			{ error: "Current and new password are required." },
			{ status: 400 },
		);
	}
	if (body.next.length < 8) {
		return NextResponse.json(
			{ error: "New password must be at least 8 characters." },
			{ status: 400 },
		);
	}
	const hash = await getPasswordHash();
	if (!hash || !verifyPassword(body.current, hash)) {
		return NextResponse.json(
			{ error: "Current password is wrong." },
			{ status: 401 },
		);
	}
	if (!kvConfigured()) {
		return NextResponse.json(
			{
				error:
					"KV is not connected, so the password can't be changed yet. Connect Upstash Redis to the opensearch-ai project in the Vercel dashboard (Storage), then redeploy.",
			},
			{ status: 503 },
		);
	}
	const ok = await setPasswordHash(hashPassword(body.next));
	if (!ok) {
		return NextResponse.json(
			{ error: "Could not save the new password." },
			{ status: 500 },
		);
	}
	return NextResponse.json({ ok: true });
};
