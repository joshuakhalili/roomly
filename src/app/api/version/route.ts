import { NextResponse } from "next/server";

/**
 * Which build is live right now. An open tab or home-screen app compares this
 * with the build it was loaded from. Public: it holds nothing but a build id.
 */
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ build: process.env.APP_BUILD_ID });
}
