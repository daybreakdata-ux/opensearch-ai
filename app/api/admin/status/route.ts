import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
	ADMIN_COOKIE,
	DEFAULT_SETTINGS,
	getAdminErrors,
	getAdminStats,
	getPasswordHash,
	getSettings,
	kvConfigured,
	verifySessionValue,
} from "@/lib/admin";

/** Full admin snapshot for the /admin page. Unauthenticated callers only
 * learn whether a password exists and whether KV is connected. */
export const GET = async () => {
	const authed = await verifySessionValue(
		cookies().get(ADMIN_COOKIE)?.value,
	);
	const hasPassword = (await getPasswordHash()) !== null;
	if (!authed) {
		return NextResponse.json({
			authenticated: false,
			kvConfigured: kvConfigured(),
			hasPassword,
		});
	}
	const [settings, stats, errors] = await Promise.all([
		getSettings(),
		getAdminStats(),
		getAdminErrors(),
	]);
	return NextResponse.json({
		authenticated: true,
		kvConfigured: kvConfigured(),
		hasPassword,
		settings,
		defaults: DEFAULT_SETTINGS,
		stats,
		errors,
	});
};
