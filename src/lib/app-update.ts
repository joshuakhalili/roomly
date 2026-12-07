import { unstable_isUnrecognizedActionError } from "next/navigation";

/**
 * Roomly lives on people's home screens, where a page can stay open for days.
 * After a release that page still calls the old build's Server Actions, and
 * still runs under the old build's security policy. Only a reload fixes both.
 */

/** True when a newer build is live. Being offline is not being out of date. */
export async function isOutdated(): Promise<boolean> {
  try {
    const res = await fetch("/api/version", {
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) return false;
    const { build } = (await res.json()) as { build?: string };
    return Boolean(build) && build !== process.env.APP_BUILD_ID;
  } catch {
    return false;
  }
}

export const isOutdatedError = unstable_isUnrecognizedActionError;

const RELOADED_KEY = "roomly-reloaded-at";

/**
 * Reloads onto the live build. Returns false if it already did so within the
 * last minute, so a problem a reload cannot fix never becomes a loop.
 */
export function reloadForUpdate(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOADED_KEY) ?? 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
  } catch {
    // Without storage there is no loop guard, so leave it to the person.
    return false;
  }
  window.location.reload();
  return true;
}
