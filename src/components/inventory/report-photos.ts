import { getPhotoUrls } from "@/lib/actions/inventory";

/** The report bucket refuses files over 15MB; this leaves room for the text. */
const PHOTO_BUDGET_BYTES = 13 * 1024 * 1024;
const SIGN_BATCH = 100;
const PARALLEL = 4;

/** Tried in order until a photo fits its share. The last is the quality floor. */
const STEPS = [
  { edge: 1600, quality: 0.75 },
  { edge: 1400, quality: 0.7 },
  { edge: 1200, quality: 0.65 },
  { edge: 1000, quality: 0.6 },
];

async function download(url: string): Promise<Blob> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Photo download failed (${res.status})`);
      return await res.blob();
    } catch (error) {
      if (attempt === 3) throw error;
      await new Promise((r) => setTimeout(r, attempt * 500));
    }
  }
}

async function isJpeg(blob: Blob) {
  const head = new Uint8Array(await blob.slice(0, 3).arrayBuffer());
  return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
}

/** Keeps a small JPEG as it is; redraws anything too big or in another format. */
async function prepare(blob: Blob, maxBytes: number): Promise<Blob> {
  if (blob.size <= maxBytes && (await isJpeg(blob)))
    return new Blob([blob], { type: "image/jpeg" });

  const url = URL.createObjectURL(blob);
  const canvas = document.createElement("canvas");
  try {
    const img = new Image();
    img.src = url;
    await img.decode();

    let result: Blob | null = null;
    for (const { edge, quality } of STEPS) {
      const scale = Math.min(
        1,
        edge / Math.max(img.naturalWidth, img.naturalHeight),
      );
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      result = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", quality),
      );
      if (result && result.size <= maxBytes) break;
    }
    if (!result) throw new Error("Photo could not be converted");
    return result;
  } finally {
    // iPhones cap total canvas memory, so hand it back straight away.
    canvas.width = canvas.height = 0;
    URL.revokeObjectURL(url);
  }
}

/**
 * Fetches every photo for a report, keyed by storage path.
 *
 * Done here rather than by react-pdf, which quietly leaves out any image it
 * cannot load. The report is what allows the originals to be deleted, so the
 * caller has to know when one is missing: its path is absent from the map.
 */
export async function loadReportPhotos(
  paths: string[],
): Promise<Map<string, Blob>> {
  const loaded = new Map<string, Blob>();
  const maxBytes = PHOTO_BUDGET_BYTES / Math.max(1, paths.length);

  for (let i = 0; i < paths.length; i += SIGN_BATCH) {
    const batch = paths.slice(i, i + SIGN_BATCH);
    const signed = await getPhotoUrls(batch);
    if (!signed.ok) throw new Error(signed.error);

    const queue = [...batch];
    await Promise.all(
      Array.from({ length: PARALLEL }, async () => {
        for (let path = queue.shift(); path; path = queue.shift()) {
          const url = signed.data[path];
          if (!url) continue;
          try {
            loaded.set(path, await prepare(await download(url), maxBytes));
          } catch (error) {
            console.error("Report photo failed", path, error);
          }
        }
      }),
    );
  }
  return loaded;
}
