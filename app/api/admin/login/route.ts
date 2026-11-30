import { NextResponse } from "next/server";
import {
	ADMIN_COOKIE,
	createSessionValue,
	getPasswordHash,
	verifyPassword,
} from "@/lib/admin";

export const POST = async (request: Request) => {
	const body = (await request.json().catch(() => ({}))) as {
		password?: unknown;
	};
	const hash = await getPasswordHash();
	if (!hash) {
		return NextResponse.json(
			{ error: "No admin password is set yet." },
			{ status: 503 },
		);
	}
	if (typeof body.password !== "string" || !verifyPassword(body.password, hash)) {
		return NextResponse.json({ error: "Wrong password." }, { status: 401 });
	}
	const res = NextResponse.json({ ok: true });
	res.cookies.set(ADMIN_COOKIE, createSessionValue(hash), {
		httpOnly: true,
		path: "/",
		sameSite: "lax",
		maxAge: 12 * 60 * 60,
		secure: process.env.NODE_ENV === "production",
	});
	return res;
};
