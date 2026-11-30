import { NextResponse } from "next/server";
import { resolveLocation } from "@/lib/location";

/** The requester's detected location (Vercel IP geolocation, city-level).
 * No login needed — it is the caller's own location, used to show what the
 * app thinks "near me" means and to prefill the menu's location field. */
export const GET = async () => {
	const location = await resolveLocation();
	return NextResponse.json({ location });
};
