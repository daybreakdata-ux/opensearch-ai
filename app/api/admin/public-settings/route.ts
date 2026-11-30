import { NextResponse } from "next/server";
import { getSettings } from "@/lib/admin";

/** Public (no login): the thinking-animation steps the home page and the
 * results view cycle through. Nothing sensitive lives here. */
export const GET = async () => {
	const settings = await getSettings();
	return NextResponse.json({ thinkingSteps: settings.thinkingSteps });
};
