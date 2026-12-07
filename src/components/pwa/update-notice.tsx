"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { isOutdated } from "@/lib/app-update";

/**
 * Offers a refresh when someone comes back to a page from an older release.
 *
 * It asks rather than reloading by itself: returning from the phone's camera
 * looks identical to reopening the app, and a reload then would throw away
 * the photo that was just taken.
 */
export function UpdateNotice() {
  const t = useTranslations("pwa");

  useEffect(() => {
    async function check() {
      if (document.visibilityState !== "visible" || !(await isOutdated())) return;
      toast.info(t("updateReady"), {
        id: "roomly-update",
        duration: Infinity,
        action: { label: t("refresh"), onClick: () => window.location.reload() },
      });
    }
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
    };
  }, [t]);

  return null;
}
