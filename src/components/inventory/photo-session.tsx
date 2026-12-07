"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import type { ChecklistPhoto } from "@/lib/types";
import { PhotoCamera } from "./photo-camera";
import { Button } from "@/components/ui/button";

export interface PhotoDestination {
  id: string;
  area: string;
  section: string;
  extra?: boolean;
}

type Shot = {
  id: string;
  sectionId: string;
  preview: string;
  status: "waiting" | "saving" | "failed" | "saved";
  file?: File;
  prepared: boolean;
  takenAt: string;
  photo?: ChecklistPhoto;
  error?: string;
};

export type PhotoSession = {
  photos: ChecklistPhoto[];
  shots: Shot[];
  pending: number;
  failed: number;
  offline: boolean;
  openCamera: (sectionId: string) => void;
  addFiles: (sectionId: string, files: File[], prepared?: boolean) => void;
  retry: (id: string) => void;
  discard: (id: string) => void;
  removeSaved: (id: string) => void;
};

const PhotoContext = createContext<PhotoSession | null>(null);

export function usePhotoSession() {
  const session = useContext(PhotoContext);
  if (!session) throw new Error("Missing inventory photo session");
  return session;
}

export function InventoryPhotoSession({
  destinations,
  photos,
  children,
}: {
  destinations: PhotoDestination[];
  photos: ChecklistPhoto[];
  children: ReactNode;
}) {
  const t = useTranslations("inventory");
  const router = useRouter();
  const [target, setTarget] = useState<string | null>(null);
  const [shots, setShots] = useState<Shot[]>([]);
  const [offline, setOffline] = useState(false);
  const dirty = useRef(false);
  const queue = useRef<Shot[]>([]);
  const running = useRef(false);
  const active = useRef(true);
  const pending = shots.filter((s) => s.status === "waiting" || s.status === "saving").length;
  const failed = shots.filter((s) => s.status === "failed").length;
  const allowed = new Set(destinations.map((item) => item.id));
  const saved = new Map(photos.map((photo) => [photo.id, photo]));
  for (const shot of shots) {
    if (shot.photo && allowed.has(shot.sectionId)) saved.set(shot.id, shot.photo);
  }

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      for (const shot of queue.current) URL.revokeObjectURL(shot.preview);
      queue.current = [];
    };
  }, []);

  useEffect(() => {
    if (!pending && !failed) return;

    function stayOnChecklist(event: MouseEvent) {
      if (event.button || event.metaKey || event.altKey || event.shiftKey || event.ctrlKey || event.defaultPrevented)
        return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.hasAttribute("download"))
        return;
      const next = new URL(link.href);
      if (next.origin !== location.origin || next.pathname === location.pathname) return;
      if (window.confirm(t("leaveUnsavedPhotos"))) return;
      event.preventDefault();
      event.stopPropagation();
    }
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    document.addEventListener("click", stayOnChecklist, true);
    window.addEventListener("beforeunload", warn);
    return () => {
      document.removeEventListener("click", stayOnChecklist, true);
      window.removeEventListener("beforeunload", warn);
    };
  }, [pending, failed, t]);

  useEffect(() => {
    if (target || pending || !dirty.current) return;
    // One refresh for a run of uploads, after closing the camera. The photo
    // rows returned by the upload are already available to the open checklist.
    const timer = window.setTimeout(() => {
      dirty.current = false;
      router.refresh();
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [target, pending, shots, router]);

  function publish() {
    if (active.current) setShots(queue.current.map((shot) => ({ ...shot })));
  }

  async function drain() {
    if (running.current || !navigator.onLine) return;
    running.current = true;
    try {
      let shot: Shot | undefined;
      while (active.current && navigator.onLine &&
        (shot = queue.current.find((item) => item.status === "waiting"))) {
        shot.status = "saving";
        publish();
        try {
          let file = shot.file!;
          if (!shot.prepared) {
            const { default: compress } = await import("browser-image-compression");
            const compressed = await compress(file, {
              maxSizeMB: 0.5,
              maxWidthOrHeight: 1600,
              useWebWorker: false,
              fileType: "image/jpeg",
            });
            file = new File([compressed], "inventory.jpg", { type: "image/jpeg" });
            if (!active.current) return;
            const oldPreview = shot.preview;
            shot.preview = URL.createObjectURL(file);
            URL.revokeObjectURL(oldPreview);
            shot.file = file;
            shot.prepared = true;
            publish();
          }

          const form = new FormData();
          form.set("id", shot.id);
          form.set("section_id", shot.sectionId);
          form.set("taken_at", shot.takenAt);
          form.set("file", file);
          const response = await fetch("/api/inventory/photos", {
            method: "POST",
            body: form,
            signal: AbortSignal.timeout(30_000),
          });
          const result = await response.json() as { photo?: ChecklistPhoto; error?: string };
          if (!response.ok || !result.photo) {
            shot.error = result.error;
            throw new Error("Photo upload was not confirmed");
          }
          shot.status = "saved";
          shot.photo = result.photo;
          shot.file = undefined;
          dirty.current = true;
        } catch {
          shot.status = navigator.onLine ? "failed" : "waiting";
        }
        publish();
      }
    } finally {
      running.current = false;
    }
  }

  useEffect(() => {
    const resume = () => { setOffline(false); void drain(); };
    const disconnect = () => setOffline(true);
    window.addEventListener("online", resume);
    window.addEventListener("offline", disconnect);
    return () => {
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", disconnect);
    };
    // The queue and its worker flags live in refs for the whole checklist.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function addFiles(sectionId: string, files: File[], prepared = false) {
    if (!files.length) return;
    setOffline(!navigator.onLine);
    for (const file of files) {
      queue.current.push({
        id: crypto.randomUUID(),
        sectionId,
        preview: URL.createObjectURL(file),
        status: "waiting",
        file,
        prepared,
        takenAt: new Date(file.lastModified || Date.now()).toISOString(),
      });
    }
    publish();
    void drain();
  }

  function retry(id: string) {
    const shot = queue.current.find((entry) => entry.id === id);
    if (!shot || shot.status !== "failed") return;
    shot.status = "waiting";
    shot.error = undefined;
    publish();
    void drain();
  }

  function remove(id: string) {
    const shot = queue.current.find((entry) => entry.id === id);
    if (!shot || (shot.status !== "failed" && shot.status !== "saved")) return;
    URL.revokeObjectURL(shot.preview);
    queue.current = queue.current.filter((entry) => entry.id !== id);
    publish();
  }

  const session: PhotoSession = {
    photos: [...saved.values()],
    shots,
    pending,
    failed,
    offline,
    openCamera: setTarget,
    addFiles,
    retry,
    discard: remove,
    removeSaved: remove,
  };

  return (
    <PhotoContext.Provider value={session}>
      {children}
      {target && (
        <PhotoCamera
          destinations={destinations}
          initialSection={target}
          session={session}
          close={() => setTarget(null)}
        />
      )}
    </PhotoContext.Provider>
  );
}

export function PhotoQueueStatus() {
  const t = useTranslations("inventory");
  const { pending, failed, offline, shots, openCamera } = usePhotoSession();
  const firstFailure = shots.find((shot) => shot.status === "failed");
  if (!pending && !failed) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted px-3 py-2 text-sm">
      <div role="status">
        {pending > 0 && <p>{offline ? t("photoOffline") : t("photoSaving", { count: pending })}</p>}
        {failed > 0 && <p className="text-destructive">{t("photoFailed", { count: failed })}</p>}
      </div>
      {firstFailure && (
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => openCamera(firstFailure.sectionId)}
        >
          {t("reviewPhotos")}
        </Button>
      )}
    </div>
  );
}
