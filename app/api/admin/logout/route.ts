import { NextResponse } from "next/server";
import { ADMIN_COOKIE } from "@/lib/admin";

export const POST = async () => {
	const res = NextResponse.json({ ok: true });
	res.cookies.set(ADMIN_COOKIE, "", {
		httpOnly: true,
		path: "/",
		sameSite: "lax",
		maxAge: 0,
	});
	return res;
};
