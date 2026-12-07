"use client";

import { useState, useTransition, useRef, useEffect } from "react";
import { useTranslations, useFormatter } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { toast } from "sonner";
import {
  updateSection,
  deletePhoto,
  getPhotoUrls,
} from "@/lib/actions/inventory";
import { isOutdatedError } from "@/lib/app-update";
import { RatingPicker } from "./rating-picker";
import { usePhotoSession } from "./photo-session";
import { PhotoThumbnail } from "./photo-thumbnail";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Camera, ImagePlus, Trash2, TriangleAlert, X } from "lucide-react";
import type { ChecklistPhoto, ChecklistSection, ConditionRating } from "@/lib/types";

export function SectionEditor({
  section,
  photos,
  removeEmpty,
  removing,
}: {
  section: ChecklistSection;
  photos: ChecklistPhoto[];
  removeEmpty?: () => void;
  removing?: boolean;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const { shots, openCamera, addFiles, removeSaved } = usePhotoSession();
  const [viewing, setViewing] = useState<ChecklistPhoto | null>(null);
  const local = new Map(shots.filter((shot) => shot.sectionId === section.id).map((shot) => [shot.id, shot.preview]));
  const [urls, setUrls] = useState<Record<string, string>>({});
  const fileRef = useRef<HTMLInputElement>(null);

  // Local copies so the pills respond instantly rather than waiting on a
  // round trip — the save happens in the background.
  const [condition, setCondition] = useState(section.condition_rating);
  const [cleanliness, setCleanliness] = useState(section.cleanliness_rating);
  const [description, setDescription] = useState(section.description ?? "");
  const [flagged, setFlagged] = useState(section.flagged_for_maintenance);

  // Photos live in a private bucket, so each needs a signed URL to display.
  // Keyed on the paths themselves so this only re-runs when the set of
  // photos actually changes, not on every render of the parent.
  const photoPaths = JSON.stringify(photos.filter((p) => !local.has(p.id)).map((p) => p.storage_path));
  useEffect(() => {
    const paths = JSON.parse(photoPaths) as string[];
    if (!paths.length) return;
    let cancelled = false;
    async function sign() {
      for (let offset = 0; offset < paths.length && !cancelled; offset += 100) {
        try {
          const res = await getPhotoUrls(paths.slice(offset, offset + 100));
          if (!cancelled && res.ok) setUrls((prior) => ({ ...prior, ...res.data }));
        } catch (error) {
          if (!cancelled && isOutdatedError(error)) toast.error(t("pwa.updateNeeded"));
        }
      }
    }
    void sign();
    return () => { cancelled = true; };
  }, [photoPaths, t]);

  function save(values: Parameters<typeof updateSection>[1]) {
    startTransition(async () => {
      const result = await updateSection(section.id, values);
      if (!result.ok) toast.error(result.error);
    });
  }

  function photoUrl(photo: ChecklistPhoto) {
    return local.get(photo.id) ?? urls[photo.storage_path];
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-4 p-4">
        <div className="flex items-start justify-between gap-3">
          <p className="font-medium">{section.section_name}</p>
          {removeEmpty && !condition && !cleanliness && !description && !flagged && (
            <Button type="button" variant="ghost" className="min-h-11 text-muted-foreground"
              disabled={removing} onClick={removeEmpty}>
              <X aria-hidden />
              {t("inventory.removeItem")}
            </Button>
          )}
          {flagged && (
            <TriangleAlert
              className="size-4 shrink-0 text-amber-600"
              aria-label={t("inventory.flagMaintenance")}
            />
          )}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:gap-6">
          <RatingPicker
            label={t("inventory.condition")}
            value={condition}
            disabled={isPending}
            onChange={(v: ConditionRating) => {
              setCondition(v);
              save({ condition_rating: v });
            }}
          />
          <RatingPicker
            label={t("inventory.cleanliness")}
            value={cleanliness}
            disabled={isPending}
            onChange={(v: ConditionRating) => {
              setCleanliness(v);
              save({ cleanliness_rating: v });
            }}
          />
        </div>

        <Textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={() => {
            if (description !== (section.description ?? ""))
              save({ description: description || null });
          }}
          placeholder={t("inventory.descriptionPlaceholder")}
          rows={2}
          aria-label={t("inventory.description")}
        />

        <div className="flex items-center gap-2">
          <Checkbox
            id={`flag-${section.id}`}
            checked={flagged}
            onCheckedChange={(v) => {
              const next = v === true;
              setFlagged(next);
              save({ flagged_for_maintenance: next });
            }}
          />
          <Label htmlFor={`flag-${section.id}`} className="font-normal">
            {t("inventory.flagMaintenance")}
          </Label>
        </div>

        <section className="flex flex-col gap-3 border-t pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">{t("inventory.photoCount", { count: photos.length })}</p>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(event) => {
                addFiles(section.id, Array.from(event.currentTarget.files ?? []));
                event.currentTarget.value = "";
              }}
            />
            <div className="flex flex-wrap gap-2">
              <Button type="button" className="min-h-11" onClick={() => openCamera(section.id)}>
                <Camera aria-hidden />
                {t("inventory.takePhoto")}
              </Button>
              <Button type="button" variant="outline" className="min-h-11" onClick={() => fileRef.current?.click()}>
                <ImagePlus aria-hidden />
                {t("inventory.addPhotos")}
              </Button>
            </div>
          </div>

          {photos.length > 0 && (
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
              {photos.map((photo, index) => (
                <li key={photo.id} className="min-w-0">
                  <button type="button" className="block aspect-square w-full overflow-hidden rounded-md focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={t("inventory.viewPhoto", { number: index + 1 })}
                    onClick={() => setViewing(photo)}
                  >
                    <PhotoThumbnail src={photoUrl(photo)} alt="" />
                  </button>
                  <p className="mt-1 truncate text-center text-xs text-muted-foreground">
                    {format.dateTime(new Date(photo.taken_at), { dateStyle: "short" })}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {viewing && (
          <Dialog open onOpenChange={(open) => { if (!open) setViewing(null); }}>
            <DialogContent className="sm:max-w-2xl">
              <DialogTitle className="pr-8">{section.section_name}</DialogTitle>
              <DialogDescription className="sr-only">{t("inventory.photos")}</DialogDescription>
              {photoUrl(viewing) ? (
                // eslint-disable-next-line @next/next/no-img-element -- local preview or private signed URL
                <img src={photoUrl(viewing)} alt={viewing.caption ?? section.section_name} className="max-h-[70dvh] w-full rounded-md object-contain" />
              ) : (
                <p role="status" className="text-muted-foreground">{t("inventory.photoUnavailable")}</p>
              )}
              <Button type="button" variant="destructive" className="min-h-11 justify-self-start"
                disabled={isPending}
                onClick={() => {
                  if (!window.confirm(t("inventory.photoRemoveConfirm"))) return;
                  startTransition(async () => {
                    try {
                      const res = await deletePhoto(viewing.id);
                      if (!res.ok) { toast.error(res.error); return; }
                      removeSaved(viewing.id);
                      setViewing(null);
                      router.refresh();
                    } catch (error) {
                      toast.error(t(isOutdatedError(error) ? "pwa.updateNeeded" : "common.error"));
                    }
                  });
                }}
              >
                <Trash2 aria-hidden />
                {t("common.delete")}
              </Button>
            </DialogContent>
          </Dialog>
        )}
      </CardContent>
    </Card>
  );
}
