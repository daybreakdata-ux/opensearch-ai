import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
	ADMIN_COOKIE,
	clearAdminErrors,
	getAdminErrors,
	verifySessionValue,
} from "@/lib/admin";

async function authed() {
	return verifySessionValue(cookies().get(ADMIN_COOKIE)?.value);
}

export const GET = async () => {
	if (!(await authed())) {
		return NextResponse.json({ error: "Not signed in." }, { status: 401 });
	}
	return NextResponse.json({ errors: await getAdminErrors() });
};

export const DELETE = async () => {
	if (!(await authed())) {
		return NextResponse.json({ error: "Not signed in." }, { status: 401 });
	}
	await clearAdminErrors();
	return NextResponse.json({ ok: true });
};
