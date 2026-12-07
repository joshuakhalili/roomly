"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, ArrowRight, Camera, ImagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type { PhotoDestination, PhotoSession } from "./photo-session";
import { PhotoThumbnail } from "./photo-thumbnail";

export function PhotoCamera({
  initialSection,
  destinations,
  session,
  close,
}: {
  initialSection: string;
  destinations: PhotoDestination[];
  session: PhotoSession;
  close: () => void;
}) {
  const t = useTranslations();
  const { shots, photos, pending, failed, offline, addFiles, retry, discard } = session;
  const [selected, setSelected] = useState(initialSection);
  const [showAllItems, setShowAllItems] = useState(
    () => destinations.some((item) => item.id === initialSection && item.extra),
  );
  const [camera, setCamera] = useState<"opening" | "ready" | "fallback">("opening");
  const [captureError, setCaptureError] = useState(false);
  const [taking, setTaking] = useState(false);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [mounted, setMounted] = useState(false);
  const setView = useCallback((node: HTMLVideoElement | null) => {
    videoRef.current = node;
    setMounted(node !== null);
  }, []);
  const native = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);

  const extraItems = destinations.filter((item) => item.extra &&
    !photos.some((photo) => photo.checklist_section_id === item.id) &&
    !shots.some((shot) => shot.sectionId === item.id));
  const visibleItems = showAllItems || extraItems.length === destinations.length
    ? destinations
    : destinations.filter((item) => item.id === selected || !extraItems.includes(item));
  const index = Math.max(0, visibleItems.findIndex((item) => item.id === selected));
  const destination = visibleItems[index];
  const recent = shots.filter((shot) => shot.sectionId === destination?.id).slice(-6).reverse();
  const failures = shots.filter((shot) => shot.status === "failed");
  const review = recent.find((shot) => shot.id === reviewing);
  const total = photos.filter((photo) => photo.checklist_section_id === destination?.id).length +
    shots.filter((shot) => shot.sectionId === destination?.id && shot.status !== "saved").length;

  function select(id: string) {
    setReviewing(null);
    setSelected(id);
  }

  useEffect(() => {
    const node = videoRef.current;
    if (!mounted || !node) return;
    const video = node;
    let disposed = false;
    let stream: MediaStream | undefined;

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
        });
        if (disposed) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        stream.getVideoTracks().forEach((track) => {
          track.addEventListener("ended", () => {
            if (!disposed) setCamera("fallback");
          });
        });
        video.srcObject = stream;
        await video.play();
      } catch {
        stream?.getTracks().forEach((track) => track.stop());
        if (!disposed) setCamera("fallback");
      }
    }

    function resume() {
      if (document.visibilityState === "visible" && video.srcObject && video.paused)
        void video.play().catch(() => setCamera("fallback"));
    }

    document.addEventListener("visibilitychange", resume);
    void start();
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", resume);
      stream?.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
    };
  }, [attempt, mounted]);

  async function capture() {
    const view = videoRef.current;
    if (!view || !view.videoWidth || !destination || taking) return;
    const takenAt = Date.now();
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1600 / Math.max(view.videoWidth, view.videoHeight));
    canvas.width = Math.round(view.videoWidth * scale);
    canvas.height = Math.round(view.videoHeight * scale);
    setTaking(true);
    setCaptureError(false);
    try {
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Photo capture unavailable");
      context.drawImage(view, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
      if (!blob) throw new Error("The camera frame could not be captured");
      addFiles(destination.id, [new File([blob], "inventory.jpg", {
        type: "image/jpeg",
        lastModified: takenAt,
      })], true);
    } catch {
      setCaptureError(true);
    } finally {
      canvas.width = canvas.height = 0;
      setTaking(false);
    }
  }

  if (!destination) return null;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent
        showCloseButton={false}
        className="photo-camera gap-0 overflow-hidden p-0 motion-reduce:animate-none sm:max-w-2xl"
      >
        <header className="flex min-w-0 items-start justify-between gap-3 border-b px-4 py-3">
          <div className="min-w-0">
            <DialogTitle className="mb-2 text-base">{t("inventory.photoMode")}</DialogTitle>
            <DialogDescription className="sr-only">{t("inventory.photoModeHint")}</DialogDescription>
            <label className="sr-only" htmlFor="photo-destination">{t("inventory.photoDestination")}</label>
            <select
              id="photo-destination"
              className="min-h-11 w-full max-w-full truncate rounded-md border bg-background px-2 text-base text-foreground"
              value={destination.id}
              onChange={(event) => select(event.target.value)}
            >
              {visibleItems.map((item) => (
                <option key={item.id} value={item.id}>{item.area} · {item.section}</option>
              ))}
            </select>
            {extraItems.length > 0 && (
              <button type="button" onClick={() => setShowAllItems(!showAllItems)}
                aria-pressed={showAllItems}
                className="block min-h-9 text-xs text-primary underline-offset-4 hover:underline">
                {t(showAllItems ? "inventory.mainItems" : "inventory.extraItems", { count: extraItems.length })}
              </button>
            )}
          </div>
          <Button type="button" variant="outline" className="min-h-11" onClick={close}>
            {t("common.done")}
          </Button>
        </header>

        <div className="relative grid min-h-0 place-items-center overflow-hidden bg-muted">
          <video
            ref={setView}
            autoPlay
            muted
            playsInline
            onPlaying={() => setCamera("ready")}
            className="absolute inset-0 size-full object-contain"
            aria-hidden
          />
          {review && (
            // eslint-disable-next-line @next/next/no-img-element -- local photo preview
            <img src={review.preview} alt={destination.section} className="absolute inset-0 z-20 size-full bg-muted object-contain" />
          )}
          {camera !== "ready" && !review && (
            <div className="z-10 mx-4 max-w-xs rounded-lg bg-background p-4 text-center">
              <p role="status">{t(camera === "opening" ? "inventory.cameraOpening" : "inventory.cameraFallback")}</p>
              {camera === "fallback" && (
                <Button type="button" variant="outline" className="mt-3 min-h-11" onClick={() => {
                  setCamera("opening");
                  setAttempt((count) => count + 1);
                }}>
                  {t("inventory.retryPhoto")}
                </Button>
              )}
            </div>
          )}
        </div>

        <div className="grid min-w-0 gap-2 border-t px-4 py-3">
          <div className="flex min-h-11 items-center justify-between gap-2">
            {recent.length > 0 && (
              <ul className="flex min-w-0 gap-1.5 overflow-x-auto px-0.5 py-0.5">
                {recent.map((shot, index) => (
                  <li key={shot.id} className="shrink-0">
                    <button type="button" className="block size-11 overflow-hidden rounded-md focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={t("inventory.viewPhoto", { number: recent.length - index })}
                      aria-pressed={review?.id === shot.id}
                      onClick={() => setReviewing(review?.id === shot.id ? null : shot.id)}
                    >
                      <PhotoThumbnail src={shot.preview} alt="" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="ml-auto shrink-0 text-right text-xs text-muted-foreground" role="status">
              <p>{t("inventory.photoCount", { count: total })}</p>
              {pending > 0 && <p className="max-w-36">{offline ? t("inventory.photoOffline") : t("inventory.photoSaving", { count: pending })}</p>}
              {failed > 0 && <p className="text-destructive">{t("inventory.photoFailed", { count: failed })}</p>}
            </div>
          </div>
          {failures.length > 0 && (
            <ul className="max-h-24 space-y-1 overflow-y-auto">
              {failures.map((shot) => {
                const item = destinations.find((entry) => entry.id === shot.sectionId);
                return (
                  <li key={shot.id} className="flex items-center gap-2 rounded-md bg-muted p-1.5">
                    <div className="size-9 shrink-0 overflow-hidden rounded">
                      <PhotoThumbnail src={shot.preview} alt="" />
                    </div>
                    <div className="min-w-0 flex-1 text-xs">
                      <p className="truncate">{item ? `${item.area} · ${item.section}` : t("inventory.photos")}</p>
                      <p className="text-destructive">{shot.error ?? t("inventory.photoRetryHint")}</p>
                    </div>
                    <Button type="button" variant="outline" className="min-h-11" onClick={() => retry(shot.id)}>
                      {t("inventory.retryPhoto")}
                    </Button>
                    <Button type="button" variant="ghost" className="min-h-11" onClick={() => discard(shot.id)}>
                      {t("inventory.discardPhoto")}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
          {captureError && <p role="alert" className="text-xs text-destructive">{t("inventory.photoRetryHint")}</p>}

          <input ref={native} type="file" accept="image/*" capture="environment" hidden
            onChange={(event) => {
              addFiles(destination.id, Array.from(event.currentTarget.files ?? []));
              event.currentTarget.value = "";
            }}
          />
          <input ref={library} type="file" accept="image/*" multiple hidden
            onChange={(event) => {
              addFiles(destination.id, Array.from(event.currentTarget.files ?? []));
              event.currentTarget.value = "";
            }}
          />
          <div className="grid grid-cols-[1fr_1.35fr] gap-2">
            <Button type="button" variant="outline" className="min-h-12 px-2" onClick={() => library.current?.click()}>
              <ImagePlus aria-hidden />
              {t("inventory.photoLibrary")}
            </Button>
            <Button type="button" className="min-h-12 px-2" disabled={taking}
              onClick={() => {
                if (review) setReviewing(null);
                else if (camera === "ready") void capture();
                else native.current?.click();
              }}>
              <Camera aria-hidden />
              {t(review ? "inventory.backToCamera" : "inventory.takePhoto")}
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="ghost" className="min-h-11"
              disabled={index === 0} onClick={() => select(visibleItems[index - 1].id)}>
              <ArrowLeft aria-hidden />
              {t("common.previous")}
            </Button>
            <Button type="button" variant="outline" className="min-h-11"
              disabled={index === visibleItems.length - 1}
              onClick={() => select(visibleItems[index + 1].id)}>
              {t("inventory.nextPhotoItem")}
              <ArrowRight aria-hidden />
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
